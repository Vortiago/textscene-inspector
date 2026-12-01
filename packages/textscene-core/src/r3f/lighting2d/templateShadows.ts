import * as THREE from 'three';
import {
  mutableTransform2D,
  transform2DXform,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import { occluderGeometry } from '../../shaders/canvas/canvasOcclusion.js';
import {
  lightShadowRow,
  type LightShadowRow,
  type ShadowAtlasRead,
} from '../../shaders/canvas/canvasLights.js';
import { canvasShadowAtlasSize } from '../../godot/rendering/canvasShadowAtlas.js';
import { CanvasShadowAtlas, type LightShadow } from '../../shaders/canvas/canvasShadowAtlas.js';
import { perObject } from '../../utils/perObject.js';
import { onScreenInto, type TargetView } from '../canvasShader/targetView.js';
import { visibleInTree } from '../visibleInTree.js';
import type { CanvasLightDeclaration } from './itemLightList.js';
import type { ShadowedLight } from './lightRows.js';
import type { ShadowCaster } from './shadowCasterRegistry.js';
import { clipRect, directionalOccluders, pointOccluders, type FrameOccluder } from './shadowCulls.js';

/** What a caster keeps between renders: its quads, built once from its segments. */
interface HeldOccluder {
  readonly segments: Float32Array;
  readonly geometry: THREE.BufferGeometry;
  /** The local bounds of its points, `aabb_cache`. */
  readonly local: readonly [number, number, number, number];
  readonly onScreen: MutableTransform2D;
}

/** Written only by `heldOccluder`; a caster's geometry goes when the caster does. */
const heldOccluders = perObject((caster: ShadowCaster) => newHeldOccluder(caster.segments));

/** A light pass's 2D shadow atlas and rows, drawn only while a lit template draw reads the pass. */
export class TemplateShadows {
  /** The lit template draws that read the pass, each added and removed by its own draw. */
  readonly litDraws = new Set<object>();
  private atlas: CanvasShadowAtlas | null = null;
  /** Written only by `draw`: each shadowed light's row fields, kept while they hold the same values. */
  private rows = new Map<number, LightShadowRow>();
  /** Written only by `draw`: what the lit draws read, the same object while it holds the same atlas. */
  private read: ShadowAtlasRead = { texture: null, size: canvasShadowAtlasSize(undefined) };
  /** Written only by `drawAtlas`: what the atlas holds, so a still frame skips the redraw. */
  private drawn: { readonly key: AtlasKey; readonly shadows: readonly LightShadow[] } | null = null;

  /** The atlas the lit draws read, with no texture while no light casts a shadow. */
  get atlasRead(): ShadowAtlasRead {
    return this.read;
  }

  /** The shadow row of the light `ordinal`, or null for a light with no shadow this render. */
  rowOf(ordinal: number): LightShadowRow | null {
    return this.rows.get(ordinal) ?? null;
  }

  /** Point lights first, then directional ones (`renderer_viewport.cpp:439-645`). */
  draw(
    gl: THREE.WebGLRenderer,
    view: TargetView,
    lights: ReadonlyMap<number, CanvasLightDeclaration>,
    casters: readonly ShadowCaster[],
    size: number
  ): void {
    const shadowed = this.litDraws.size > 0 ? shadowedLights(lights, view) : [];
    if (shadowed.length === 0) {
      this.rows.clear();
      this.readAtlas(null, size);
      return;
    }
    const occluders = frameOccluders(casters, view);
    const shadows = this.drawAtlas(gl, view, { size, shadowed, occluders });
    this.rows = new Map(
      shadowed.map(({ ordinal, light }, index) => [
        ordinal,
        this.keptRow(ordinal, lightShadowRow(shadows[index]!, shadowTermOf(light), size)),
      ])
    );
    this.readAtlas(this.atlasOf(size).texture, size);
  }

  dispose(): void {
    this.atlas?.dispose();
    this.atlas = null;
    this.drawn = null;
    this.rows.clear();
  }

  /** Each shadowed light's place in the atlas, drawn again only when what the atlas holds moves. */
  private drawAtlas(gl: THREE.WebGLRenderer, view: TargetView, inputs: AtlasInputs): readonly LightShadow[] {
    const atlas = this.atlasOf(inputs.size);
    const key = atlasKey(inputs, view);
    if (this.drawn && sameAtlasKey(this.drawn.key, key)) return this.drawn.shadows;
    const { shadowed, occluders } = inputs;
    const shadows: LightShadow[] = [];
    atlas.drawing(gl, () => {
      atlas.setOccluders(occluders);
      shadowed.forEach(({ light }, index) => {
        shadows.push(
          light.kind === 'point'
            ? atlas.drawPositional(gl, index, light, occluders, pointOccluders(light, occluders))
            : atlas.drawDirectional(
                gl,
                index,
                directionalLight(light, view),
                directionalOccluders(light, view, occluders)
              )
        );
      });
    });
    this.drawn = { key, shadows };
    return shadows;
  }

  private readAtlas(texture: THREE.Texture | null, size: number): void {
    if (this.read.texture !== texture || this.read.size !== size) this.read = { texture, size };
  }

  private atlasOf(size: number): CanvasShadowAtlas {
    if (this.atlas?.size === size) return this.atlas;
    this.atlas?.dispose();
    this.drawn = null;
    return (this.atlas = new CanvasShadowAtlas(size));
  }

  /** The held row while `row` holds its values, so a still light keeps its listing. */
  private keptRow(ordinal: number, row: LightShadowRow): LightShadowRow {
    const held = this.rows.get(ordinal);
    return held && sameShadowRow(held, row) ? held : row;
  }
}

type ShadowedEntry = { readonly ordinal: number; readonly light: ShadowedLight };

/** What one atlas draw reads: its width, its lights in atlas order, and the occluders. */
interface AtlasInputs {
  readonly size: number;
  readonly shadowed: readonly ShadowedEntry[];
  readonly occluders: readonly FrameOccluder[];
}

/** What an atlas draw holds: each number it read, and each occluder's geometry. */
interface AtlasKey {
  readonly numbers: readonly number[];
  readonly geometries: readonly THREE.BufferGeometry[];
}

const TRANSFORM_KEYS = ['a', 'b', 'c', 'd', 'tx', 'ty'] as const;

const transformNumbers = (t: Transform2DColumns) => TRANSFORM_KEYS.map((key) => t[key]);

function lightNumbers({ light }: ShadowedEntry): number[] {
  const reach = light.kind === 'point' ? light.radius : light.term.maxDistance;
  return [...transformNumbers(light.onScreen), reach, light.term.shadow.itemCullMask];
}

function atlasKey({ size, shadowed, occluders }: AtlasInputs, view: TargetView): AtlasKey {
  const { w, h } = clipRect(view);
  const occluderNumbers = occluders.flatMap((occluder) => [
    ...transformNumbers(occluder.onScreen),
    occluder.cullMode,
    occluder.lightMask,
  ]);
  return {
    numbers: [size, w, h, shadowed.length, ...shadowed.flatMap(lightNumbers), ...occluderNumbers],
    geometries: occluders.map(({ geometry }) => geometry),
  };
}

function sameAtlasKey(a: AtlasKey, b: AtlasKey): boolean {
  return (
    a.numbers.length === b.numbers.length &&
    a.numbers.every((value, index) => value === b.numbers[index]) &&
    a.geometries.length === b.geometries.length &&
    a.geometries.every((geometry, index) => geometry === b.geometries[index])
  );
}

function sameTransform(a: Transform2DColumns, b: Transform2DColumns): boolean {
  return TRANSFORM_KEYS.every((key) => a[key] === b[key]);
}

/** The shadowed lights of `lights` on `view`: the point lights, then the directional ones. */
function shadowedLights(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  view: TargetView
): ShadowedEntry[] {
  const listed = [...lights].flatMap(([ordinal, declaration]) => {
    const light = declaration.rowSource?.shadowedLight(view);
    return light ? [{ ordinal, light }] : [];
  });
  return [
    ...listed.filter(({ light }) => light.kind === 'point'),
    ...listed.filter(({ light }) => light.kind === 'directional'),
  ];
}

function shadowTermOf({ term }: ShadowedLight): { color: LightShadowRow['color']; smooth: number } {
  return { color: term.shadow.color, smooth: term.shadow.filterSmooth };
}

/** Each visible caster's occluder in viewport pixels (`renderer_viewport.cpp:528-548`). */
function frameOccluders(casters: readonly ShadowCaster[], view: TargetView): FrameOccluder[] {
  return casters.flatMap((caster) => {
    if (!visibleInTree(caster.object)) return [];
    const held = heldOccluder(caster);
    caster.object.updateWorldMatrix(true, false);
    onScreenInto(held.onScreen, view, caster.object);
    const [minX, minY, maxX, maxY] = held.local;
    const corner = (x: number, y: number) => transform2DXform(held.onScreen, { x, y });
    return [
      {
        geometry: held.geometry,
        cullMode: caster.cullMode,
        onScreen: held.onScreen,
        lightMask: caster.occluderLightMask,
        bounds: [corner(minX, minY), corner(maxX, minY), corner(maxX, maxY), corner(minX, maxY)],
      },
    ];
  });
}

function heldOccluder(caster: ShadowCaster): HeldOccluder {
  const held = heldOccluders(caster);
  // A caster is replaced, not changed, when its polygon changes, so its segments name its geometry.
  if (held.segments !== caster.segments) throw new Error('expected a caster to keep its segments');
  return held;
}

/** The quads and Godot-local bounds of `segments`, three-local `[ax, ay, 0, …]` with y up. */
function newHeldOccluder(segments: Float32Array): HeldOccluder {
  const points = segments.length / 3;
  const pairs = new Float32Array(points * 2);
  const local: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let point = 0; point < points; point++) {
    const x = segments[point * 3]!;
    // `onScreen` maps Godot's y-down local frame, and a flipped y would also flip the cull winding.
    const y = -segments[point * 3 + 1]!;
    pairs[point * 2] = x;
    pairs[point * 2 + 1] = y;
    local[0] = Math.min(local[0], x);
    local[1] = Math.min(local[1], y);
    local[2] = Math.max(local[2], x);
    local[3] = Math.max(local[3], y);
  }
  return { segments, geometry: occluderGeometry(pairs), local, onScreen: mutableTransform2D() };
}

function directionalLight(light: Extract<ShadowedLight, { kind: 'directional' }>, view: TargetView) {
  return { onScreen: light.onScreen, cullDistance: light.term.maxDistance, clip: clipRect(view) };
}

function sameShadowRow(a: LightShadowRow, b: LightShadowRow): boolean {
  const sameMatrix = sameTransform(a.matrix, b.matrix);
  const sameColor = (['r', 'g', 'b', 'a'] as const).every((key) => a.color[key] === b.color[key]);
  return (
    sameMatrix && sameColor && a.zFar === b.zFar && a.yOffset === b.yOffset && a.pixelSize === b.pixelSize
  );
}
