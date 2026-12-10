/**
 * The light lists of one canvas's 2D light pass, planned in the frame that changes them: a light,
 * a placement or a read. Godot builds each item's list in the frame that draws it
 * (`renderer_viewport.cpp:470`), so a list the cap changes is drawn and read in that frame.
 */

import * as THREE from 'three';
import {
  planLightLists,
  APART_ATTACHMENTS,
  type ApartLightPlan,
  type ListAttachments,
  type CanvasLightDeclaration,
  type LightListPlan,
} from './itemLightList.js';
import type { CanvasLightList } from './lightPassContext.js';
import type { PlacementRegistry } from './lightRegistry.js';
import { AccumulationTargets } from './lightAccumulationTargets.js';
import type { AccumulationList, SummedAccumulation } from './lightAccumulationPass.js';
import type { TargetShape } from '../offscreen/targets.js';
import { apartLightCapacity } from './normalMappedLighting.js';

/** The shape of each plan's summed target, by plan id. */
function summedShapes(plans: readonly LightListPlan[]): ReadonlyMap<string, TargetShape> {
  return new Map(
    plans.flatMap((plan) =>
      plan.attachments ? [[plan.id, { attachments: plan.attachments.count, layers: null }]] : []
    )
  );
}

/** The shape of the layered target of each plan that keeps its lights apart, by plan id. */
function apartShapes(plans: readonly LightListPlan[]): ReadonlyMap<string, TargetShape> {
  return new Map(
    plans.flatMap((plan) =>
      plan.lightsApart
        ? [
            [
              plan.id,
              {
                layers: plan.lightsApart.entries.length,
                attachments: plan.lightsApart.tintsShadow ? APART_ATTACHMENTS.shadowTint + 1 : 1,
              },
            ],
          ]
        : []
    )
  );
}

/** The texture of `buffer` in a list's summed target, or null while the list holds none. */
function summedTexture(
  summed: SummedAccumulation | null,
  buffer: keyof Omit<ListAttachments, 'count'>
): THREE.Texture | null {
  if (!summed) return null;
  const attachment = summed.attachments[buffer];
  return attachment < 0 ? null : summed.target.textures[attachment]!;
}

/** Each layer's mode, as `ApartLightBuffers.modes` describes it. */
function apartModes(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  apart: ApartLightPlan
): THREE.Vector3[] {
  return apart.entries.map((entry, layer) => {
    const light = lights.get(entry.ordinal)!;
    return new THREE.Vector3(light.sequence === null ? 1 : 0, light.mixes ? 1 : 0, apart.tintLayers[layer]!);
  });
}

/** The place and mode of a slot past the count, which the program's loop breaks before. */
const UNUSED_SLOT = new THREE.Vector3(0, 0, -1);

/** `vectors` run on to the program's capacity: three uploads a uniform array whole. */
function toCapacity(vectors: THREE.Vector3[]): THREE.Vector3[] {
  const capacity = apartLightCapacity(vectors.length);
  while (vectors.length < capacity) vectors.push(UNUSED_SLOT);
  return vectors;
}

export class LightListBook {
  /** The accumulation each placement reads, by `placementId`: the same map, rewritten by each plan. */
  readonly lists = new Map<string, CanvasLightList>();
  /** What the pass draws, a new array for each plan. */
  accumulation: readonly AccumulationList[] = [];
  /** The lights a normal-mapped item reads apart, which the pass places each frame. */
  apartOrdinals: ReadonlySet<number> = new Set();
  private plannedLights: ReadonlyMap<number, CanvasLightDeclaration> | null = null;
  private plannedVersion = -1;
  private readonly summed: AccumulationTargets;
  private readonly apart: AccumulationTargets;

  constructor(
    type: THREE.TextureDataType,
    /** The place vector of light `ordinal`, the same one for the canvas's life. */
    private readonly apartPlace: (ordinal: number) => THREE.Vector3
  ) {
    this.summed = new AccumulationTargets(type);
    this.apart = new AccumulationTargets(type);
  }

  /**
   * Plans again where `lights` or `placements` changed since the last plan, and answers whether it did.
   * @perFrame
   */
  plan(lights: ReadonlyMap<number, CanvasLightDeclaration>, placements: PlacementRegistry): boolean {
    if (lights === this.plannedLights && placements.version === this.plannedVersion) return false;
    this.replan(lights, placements);
    return true;
  }

  /** @notPerFrame the book plans only in a frame that changes a light, a placement or a read */
  private replan(lights: ReadonlyMap<number, CanvasLightDeclaration>, placements: PlacementRegistry): void {
    this.plannedLights = lights;
    this.plannedVersion = placements.version;
    const plans = planLightLists(lights, placements.declarations());
    const summedTargets = this.summed.update(summedShapes(plans));
    const apartTargets = this.apart.update(apartShapes(plans));
    this.accumulation = plans.map((plan) => ({
      entries: new Map(plan.entries.map((entry) => [entry.ordinal, entry])),
      placementIds: plan.placementIds,
      summed: plan.attachments && { target: summedTargets.get(plan.id)!, attachments: plan.attachments },
      apart: plan.lightsApart && {
        ...plan.lightsApart,
        target: apartTargets.get(plan.id) as THREE.WebGLArrayRenderTarget,
      },
    }));
    this.apartOrdinals = new Set(
      plans.flatMap((plan) => plan.lightsApart?.entries.map((entry) => entry.ordinal) ?? [])
    );
    this.publish(lights);
  }

  /** @notPerFrame as `replan` */
  private publish(lights: ReadonlyMap<number, CanvasLightDeclaration>): void {
    this.lists.clear();
    for (const { apart, summed, placementIds } of this.accumulation) {
      const list: CanvasLightList = {
        buffer: summedTexture(summed, 'plain'),
        lightOnlyBuffer: summedTexture(summed, 'lightOnly'),
        shadowTintBuffer: summedTexture(summed, 'shadowTint'),
        apart: apart && {
          buffer: apart.target.textures[APART_ATTACHMENTS.light]!,
          shadowTintBuffer: apart.target.textures[APART_ATTACHMENTS.shadowTint] ?? null,
          count: apart.entries.length,
          places: toCapacity(apart.entries.map((entry) => this.apartPlace(entry.ordinal))),
          modes: toCapacity(apartModes(lights, apart)),
        },
      };
      for (const id of placementIds) this.lists.set(id, list);
    }
  }

  dispose(): void {
    this.summed.dispose();
    this.apart.dispose();
  }
}
