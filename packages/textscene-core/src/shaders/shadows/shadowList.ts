import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { compareOpaqueDraws } from '../../godot/rendering/drawSort.js';
import { compareSurfaceKeys } from '../../godot/rendering/surfaceRepeats.js';
import { castsShadowOf } from '../pipeline/castsShadow.js';
import { drawOrderOf } from '../pipeline/drawOrder.js';
import type { Drawable } from '../pipeline/drawable.js';
import { drawSortDepth } from '../pipeline/drawDepth.js';
import { mergeRepeats } from '../pipeline/repeats/repeatRuns.js';
import { type RepeatMaterial, repeatMaterialOf } from '../pipeline/repeats/repeatSources.js';
import {
  fillSurfaceRepeat,
  hasNoOwnBuffers,
  RepeatView,
  SurfaceRepeat,
} from '../pipeline/repeats/surfaceRepeat.js';
import { RepeatedDraws } from '../pipeline/repeats/repeatedDraw.js';
import { shadowInputsOf } from '../pipeline/shadowCasters.js';
import { INSTANCES_PER_DRAW } from '../spatial/instanceData.js';
import { ParaboloidCamera } from './positional/paraboloidCamera.js';
import { listedCasterOf, type ListedCaster } from './godotCasters.js';

/** The standalone shader package has no light-pairing host. */
const UNPAIRED: RepeatMaterial = { capacity: INSTANCES_PER_DRAW, flagsOf: () => 0 };

/** A draw keeps its original material for the sort, even where a shared material casts its shadow. */
class ShadowDraw {
  readonly repeat = new SurfaceRepeat();
  geometry!: THREE.BufferGeometry;
  group!: THREE.GeometryGroup | null;
  material!: THREE.Material;
  side!: THREE.Side;
  lodIndex = 0;
  lod: Pick<THREE.GeometryGroup, 'start' | 'count'> | null = null;
  own = false;
  offset = 0;

  object!: Drawable;

  /** @perFrame */
  fill(
    object: Drawable,
    caster: ListedCaster,
    material: THREE.Material,
    group: THREE.GeometryGroup | null,
    rule: RepeatMaterial,
    view: RepeatView,
    depth: number
  ): void {
    this.object = object;
    const geometry = (this.geometry = object.geometry);
    this.material = material;
    this.group = group;
    this.side = caster.side(material);
    this.own = caster.usesOwnDepth || shadowInputsOf(material)!.drawsOwnDepth;
    const lods = caster.lods?.(geometry, group);
    const lod = (this.lod = lods ? caster.pick!(lods, view.width) : null);
    this.lodIndex = lod ? lods!.indexOf(lod) + 1 : 0;
    fillSurfaceRepeat(this.repeat, rule, this, geometry, view, depth, this);
  }
}

/** Drop even the entries that left the sorted list when their run merged.
 * @perFrame
 */
function release(draw: {
  object: unknown;
  material: unknown;
  geometry: unknown;
  group: unknown;
  lod: unknown;
}): void {
  draw.object = draw.material = draw.geometry = draw.group = draw.lod = null;
}

/** render_forward_clustered.h:498-523 */
function compareCasters(a: ShadowDraw, b: ShadowDraw): number {
  if (a.material !== b.material) {
    return (
      compareOpaqueDraws(drawOrderOf(a.material), drawOrderOf(b.material)) || a.material.id - b.material.id
    );
  }
  return compareSurfaceKeys(a.repeat.key, b.repeat.key);
}

/**
 * Whether all of a drawable's groups belong to the Forward+ shadow list.
 * @perFrame
 */
export function listsCaster(object: Drawable): boolean {
  if (!listedCasterOf(object) || !hasNoOwnBuffers(object, object.geometry)) return false;
  const material = object.material;
  if (!Array.isArray(material)) return listsMaterial(material);
  for (let i = 0; i < material.length; i++) {
    const group = material[i];
    if (group && !listsMaterial(group)) return false;
  }
  return true;
}

/** @perFrame */
function listsMaterial(material: THREE.Material): boolean {
  return !!shadowInputsOf(material)?.instances?.recordOf;
}

/** One split, face or paraboloid. Never shares runs or depth layers with another view. */
export class ShadowList {
  readonly draws: ShadowDraw[] = [];
  readonly view = new RepeatView();
  private readonly pool: ShadowDraw[] = [];
  private readonly repeated = new RepeatedDraws();
  objects = 0;

  /** @perFrame */
  begin(scene: THREE.Scene, camera: THREE.Camera, width: number): void {
    this.clear();
    this.view.lookThrough(camera);
    // render_scene_data_rd.h:50
    this.view.isOrthogonal = false;
    if (camera instanceof ParaboloidCamera) this.view.zMax = 2;
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
      // renderer_scene_cull.cpp:2334-2341
      const { left, right, top, bottom, near } = camera as THREE.OrthographicCamera;
      this.view.position.set((left + right) / 2, (top + bottom) / 2, -near).applyMatrix4(camera.matrixWorld);
    }
    this.view.scene = scene;
    this.view.width = width;
  }

  /** @perFrame */
  cull(
    camera: THREE.Camera,
    layers: THREE.Layers,
    frustum: THREE.Frustum,
    casters: readonly Drawable[]
  ): void {
    for (let i = 0; i < casters.length; i++) {
      const object = casters[i]!;
      if (!object.layers.test(layers) || (object.frustumCulled && !object.intersectsFrustum(frustum)))
        continue;
      const caster = listedCasterOf(object)!;
      if (caster.draws(object, camera)) this.add(object, caster);
    }
  }

  /** render_forward_clustered.cpp:2799-2802
   * @perFrame
   */
  merge(): void {
    this.view.scene = null;
    this.draws.sort(compareCasters);
    mergeRepeats(this.draws, this.repeated);
  }

  /** @perFrame */
  add(object: Drawable, caster: ListedCaster): void {
    const { material, geometry } = object;
    const depth = drawSortDepth(object, geometry, this.view);
    const groups = Array.isArray(material) ? geometry.groups : null;
    const count = groups ? groups.length : 1;
    for (let i = 0; i < count; i++) {
      const group = groups?.[i] ?? null;
      const surface = Array.isArray(material) ? material[group!.materialIndex ?? 0] : material;
      if (!surface?.visible || !castsShadowOf(surface)) continue;
      const draw = (this.pool[this.objects++] ??= new ShadowDraw());
      draw.fill(object, caster, surface, group, repeatMaterialOf(surface) ?? UNPAIRED, this.view, depth);
      this.draws.push(draw);
    }
  }

  /** @perFrame */
  clear(): void {
    this.view.scene = null;
    this.repeated.reset();
    for (let i = 0; i < this.objects; i++) release(this.pool[i]!);
    truncate(this.draws, 0);
    this.objects = 0;
  }
}
