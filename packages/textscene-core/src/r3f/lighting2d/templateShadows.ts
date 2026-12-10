import * as THREE from 'three';
import {
  mutableTransform2D,
  transform2DXformInto,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import type { Vector2 } from '../../godot/math/vector.js';
import {
  lightShadowRow,
  type LightShadowRow,
  type ShadowAtlasRead,
} from '../../shaders/canvas/canvasLights.js';
import { canvasShadowAtlasSize } from '../../godot/rendering/canvasShadowAtlas.js';
import type {
  CanvasShadowAtlas,
  LightShadow,
  ShadowOccluder,
} from '../../shaders/canvas/canvasShadowAtlas.js';
import type { ShadowAtlasKit } from '../../shaders/canvas/shadowAtlasKit.js';
import { pointBounds } from '../editRect/pointBounds.js';
import { clipRectInto, onScreenInto, type TargetView } from '../canvasShader/targetView.js';
import { visibleInTree } from '../visibleInTree.js';
import type { CanvasLightDeclaration } from './itemLightList.js';
import type { ShadowedLight } from './lightRows.js';
import type { ShadowCaster } from './shadowCasterRegistry.js';
import { directionalOccludersInto, pointOccluders, type FrameOccluder } from './shadowCulls.js';
import { drawsWithout, withFrameStep } from '../frameProfile/frameProfile.js';
import { warnWithoutFloatColour } from './floatColourWarning.js';
import { sameElements } from '../../utils/sameElements.js';
import { truncate } from '@textscene/utils/truncate';

/** What a caster keeps between renders: its quads, built once from its edges. */
interface HeldOccluder {
  /** `aabb_cache`, in Godot's local frame. */
  readonly local: Rect2;
  /** The caster's occluder and its quads, rewritten by each render that draws it. */
  readonly occluder: MutableOccluder;
  /** The last render that listed the caster: a caster unlisted since is gone. */
  listedAt: number;
}

interface MutableOccluder extends FrameOccluder {
  readonly onScreen: MutableTransform2D;
  cullMode: number;
  lightMask: number;
  readonly bounds: [Vector2, Vector2, Vector2, Vector2];
}

/** A light pass's 2D shadow atlas and rows, drawn only while a lit template draw reads the pass. */
export class TemplateShadows {
  /** Written only by `addLitDraw` and `removeLitDraw`: the lit template draws that read the pass. */
  private readonly litDraws = new Set<object>();
  /** Written only by `addLitDraw`: the atlas parts, which arrive with the first lit draw. */
  private kit: ShadowAtlasKit | null = null;
  private atlas: CanvasShadowAtlas | null = null;
  /** Written only by `draw`: each shadowed light's row, rebuilt only when the atlas key misses. */
  private rows = new Map<number, LightShadowRow>();
  /** Written only by `draw`: what the lit draws read, the same object while it holds the same atlas. */
  private read: ShadowAtlasRead = { texture: null, size: canvasShadowAtlasSize(undefined) };
  /** Written only by `draw`: what the atlas and rows hold, so a still frame skips the redraw. */
  private drawnKey: AtlasKey | null = null;
  /** The key `draw` fills each frame, swapped with `drawnKey` on a miss. */
  private nextKey: AtlasKey = { numbers: [], geometries: [] };
  /** Written only by `listShadowed`, each frame: entries kept so a frame builds none. */
  private readonly shadowed: MutableEntry[] = [];
  private readonly directional: MutableEntry[] = [];
  /** Written only by `listShadowed`: the view it lists on, and how many entries of each kind it wrote. */
  private listedView: TargetView | null = null;
  private pointCount = 0;
  private directionalCount = 0;
  /** Written only by `listOccluders`: each polygon's quads, disposed once no caster holds them. */
  private readonly held = new Map<Float32Array, HeldOccluder>();
  /** Counts the renders `listOccluders` runs, which stamp the casters they list. */
  private renders = 0;
  /** Refilled by `listOccluders` each render. The render reads it before the next refill. */
  private readonly occluders: FrameOccluder[] = [];
  /** Rewritten by each `draw`, which draws the atlas before it returns. */
  private readonly clip: Rect2 = { x: 0, y: 0, w: 0, h: 0 };

  /** Adds a lit template draw that reads the pass, with the atlas parts it loaded. */
  addLitDraw(draw: object, kit: ShadowAtlasKit): void {
    this.litDraws.add(draw);
    this.kit = kit;
  }

  removeLitDraw(draw: object): void {
    this.litDraws.delete(draw);
  }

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
    const { kit } = this;
    if (this.litDraws.size === 0 || !kit) {
      this.dispose();
      this.readAtlas(null, size);
      return;
    }
    const shadowed = this.drawsShadows(gl) ? this.listShadowed(lights, view) : NO_SHADOWED;
    if (shadowed.length === 0) {
      this.rows.clear();
      this.drawnKey = null;
      this.readAtlas(null, size);
      return;
    }
    const occluders = this.listOccluders(casters, view, kit);
    const inputs = { size, clip: clipRectInto(this.clip, view), shadowed, occluders };
    const key = fillAtlasKey(this.nextKey, inputs);
    if (this.drawnKey && sameAtlasKey(this.drawnKey, key)) return;
    warnWithoutFloatColour(gl, 'shadows');
    const atlas = this.atlasOf(size, kit);
    let shadows: LightShadow[] = [];
    withFrameStep(gl, '2D shadow atlas', () => (shadows = drawAtlas(gl, atlas, inputs)));
    this.rows = new Map(
      shadowed.map(({ ordinal, light }, index) => [
        ordinal,
        lightShadowRow(shadows[index]!, shadowTermOf(light), size),
      ])
    );
    this.readAtlas(atlas.texture, size);
    this.nextKey = this.drawnKey ?? { numbers: [], geometries: [] };
    this.drawnKey = key;
  }

  /**
   * The shadowed lights of `lights` on `view`: the point lights, then the directional ones.
   * @perFrame
   */
  private listShadowed(
    lights: ReadonlyMap<number, CanvasLightDeclaration>,
    view: TargetView
  ): readonly ShadowedEntry[] {
    const { shadowed, directional } = this;
    this.listedView = view;
    this.pointCount = 0;
    this.directionalCount = 0;
    lights.forEach(this.listLight);
    const { pointCount: points, directionalCount: directionals } = this;
    for (let index = 0; index < directionals; index++) {
      const { ordinal, light } = directional[index]!;
      writeEntry(shadowed, points + index, ordinal, light);
    }
    truncate(shadowed, points + directionals);
    truncate(directional, directionals);
    return shadowed;
  }

  /** Writes the entry of a light that casts a shadow on the view `listShadowed` lists. */
  private readonly listLight = (declaration: CanvasLightDeclaration, ordinal: number): void => {
    const light = declaration.rowSource?.shadowedLight(this.listedView!);
    if (light?.kind === 'point') writeEntry(this.shadowed, this.pointCount++, ordinal, light);
    else if (light) writeEntry(this.directional, this.directionalCount++, ordinal, light);
  };

  /** Whether this frame draws shadows: a recording or `?without=shadows` measures it without them. */
  private drawsShadows(gl: THREE.WebGLRenderer): boolean {
    return !drawsWithout(gl, 'shadows');
  }

  dispose(): void {
    this.atlas?.dispose();
    this.atlas = null;
    this.drawnKey = null;
    this.rows.clear();
    for (const { occluder } of this.held.values()) occluder.geometry.dispose();
    this.held.clear();
  }

  /** The visible casters' occluders on `view`, the quads of the casters gone disposed. */
  private listOccluders(
    casters: readonly ShadowCaster[],
    view: TargetView,
    kit: ShadowAtlasKit
  ): readonly FrameOccluder[] {
    const { held, occluders } = this;
    const render = ++this.renders;
    let listed = 0;
    for (let index = 0; index < casters.length; index++) {
      const caster = casters[index]!;
      const isVisible = visibleInTree(caster.object);
      let kept = held.get(caster.edges);
      // A hidden caster keeps the quads it has, and builds none until it shows.
      if (!kept && isVisible) held.set(caster.edges, (kept = newHeldOccluder(caster.edges, kit)));
      if (!kept) continue;
      kept.listedAt = render;
      if (isVisible) occluders[listed++] = frameOccluder(kept, caster, view);
    }
    truncate(occluders, listed);
    held.forEach((kept, edges) => {
      if (kept.listedAt === render) return;
      kept.occluder.geometry.dispose();
      held.delete(edges);
    });
    return occluders;
  }

  private readAtlas(texture: THREE.Texture | null, size: number): void {
    if (this.read.texture !== texture || this.read.size !== size) this.read = { texture, size };
  }

  private atlasOf(size: number, kit: ShadowAtlasKit): CanvasShadowAtlas {
    if (this.atlas?.size === size) return this.atlas;
    this.atlas?.dispose();
    return (this.atlas = kit.createAtlas(size));
  }
}

type ShadowedEntry = { readonly ordinal: number; readonly light: ShadowedLight };
type MutableEntry = { ordinal: number; light: ShadowedLight };

const NO_SHADOWED: readonly ShadowedEntry[] = [];

/** Writes entry `at` of `entries`, reusing the entry an earlier frame left there. */
function writeEntry(entries: MutableEntry[], at: number, ordinal: number, light: ShadowedLight): void {
  const entry = entries[at];
  if (!entry) {
    entries[at] = { ordinal, light };
    return;
  }
  entry.ordinal = ordinal;
  entry.light = light;
}

/** What one atlas draw reads: its width, the viewport, its lights in atlas order, and the occluders. */
interface AtlasInputs {
  readonly size: number;
  readonly clip: Rect2;
  readonly shadowed: readonly ShadowedEntry[];
  readonly occluders: readonly FrameOccluder[];
}

/** What an atlas draw and its rows hold: each number they read, and each occluder's geometry. */
interface AtlasKey {
  readonly numbers: number[];
  readonly geometries: THREE.BufferGeometry[];
}

/** Rewritten for each directional light, which the atlas draws before the next one. */
const directionalScratch: ShadowOccluder[] = [];

/** Each shadowed light's place in `atlas`, drawn from `inputs`. */
function drawAtlas(gl: THREE.WebGLRenderer, atlas: CanvasShadowAtlas, inputs: AtlasInputs): LightShadow[] {
  const { clip, shadowed, occluders } = inputs;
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
              { onScreen: light.onScreen, cullDistance: light.term.maxDistance, clip },
              directionalOccludersInto(directionalScratch, light, clip, occluders)
            )
      );
    });
  });
  return shadows;
}

/** Writes numbers into an array from its start, keeping its storage between frames. */
class NumberCursor {
  private numbers: number[] = [];
  private at = 0;

  start(numbers: number[]): this {
    this.numbers = numbers;
    this.at = 0;
    return this;
  }

  // One number a call, not a rest parameter: that builds an array for each call each frame.
  put(value: number): void {
    this.numbers[this.at++] = value;
  }

  putColour({ r, g, b, a }: { r: number; g: number; b: number; a: number }): void {
    this.put(r);
    this.put(g);
    this.put(b);
    this.put(a);
  }

  putTransform({ a, b, c, d, tx, ty }: Transform2DColumns): void {
    this.put(a);
    this.put(b);
    this.put(c);
    this.put(d);
    this.put(tx);
    this.put(ty);
  }

  /** Drops what a longer fill left. */
  end(): void {
    truncate(this.numbers, this.at);
  }
}

/** Rebound by each `fillAtlasKey`, which runs to its end before the next. */
const keyCursor = new NumberCursor();

/** Fills `key` in place, so a still frame allocates no key. */
function fillAtlasKey(key: AtlasKey, { size, clip, shadowed, occluders }: AtlasInputs): AtlasKey {
  const cursor = keyCursor.start(key.numbers);
  cursor.put(size);
  cursor.put(clip.x);
  cursor.put(clip.y);
  cursor.put(clip.w);
  cursor.put(clip.h);
  cursor.put(shadowed.length);
  for (let index = 0; index < shadowed.length; index++) {
    const { ordinal, light } = shadowed[index]!;
    const { shadow } = light.term;
    cursor.put(ordinal);
    cursor.put(light.kind === 'point' ? light.radius : light.term.maxDistance);
    cursor.put(shadow.itemCullMask);
    cursor.put(shadow.filterSmooth);
    cursor.putColour(shadow.color);
    cursor.putTransform(light.onScreen);
    // A point light's rect culls its occluders, and `texture_offset` moves it with no other number.
    if (light.kind === 'point')
      for (let corner = 0; corner < light.rect.length; corner++) {
        const point = light.rect[corner]!;
        cursor.put(point.x);
        cursor.put(point.y);
      }
  }
  for (let index = 0; index < occluders.length; index++) {
    const occluder = occluders[index]!;
    cursor.put(occluder.cullMode);
    cursor.put(occluder.lightMask);
    cursor.putTransform(occluder.onScreen);
    key.geometries[index] = occluder.geometry;
  }
  cursor.end();
  truncate(key.geometries, occluders.length);
  return key;
}

function sameAtlasKey(a: AtlasKey, b: AtlasKey): boolean {
  return sameElements(a.numbers, b.numbers) && sameElements(a.geometries, b.geometries);
}

function shadowTermOf({ term }: ShadowedLight): { color: LightShadowRow['color']; smooth: number } {
  return { color: term.shadow.color, smooth: term.shadow.filterSmooth };
}

/** Scratch of `frameOccluder`: one corner of the local bounds, read before the next. */
const localCorner: Vector2 = { x: 0, y: 0 };

/**
 * `caster`'s occluder in viewport pixels (`renderer_viewport.cpp:528-548`), written into the kept one.
 * @perFrame
 */
function frameOccluder(kept: HeldOccluder, caster: ShadowCaster, view: TargetView): FrameOccluder {
  const { occluder, local } = kept;
  caster.object.updateWorldMatrix(true, false);
  onScreenInto(occluder.onScreen, view, caster.object);
  occluder.cullMode = caster.cullMode;
  occluder.lightMask = caster.occluderLightMask;
  const { x, y, w, h } = local;
  boundsCorner(occluder, 0, x, y);
  boundsCorner(occluder, 1, x + w, y);
  boundsCorner(occluder, 2, x + w, y + h);
  boundsCorner(occluder, 3, x, y + h);
  return occluder;
}

function boundsCorner(occluder: MutableOccluder, corner: number, x: number, y: number): void {
  localCorner.x = x;
  localCorner.y = y;
  transform2DXformInto(occluder.bounds[corner]!, occluder.onScreen, localCorner);
}

/** The quads and Godot-local bounds of a caster's `edges`. */
function newHeldOccluder(edges: Float32Array, kit: ShadowAtlasKit): HeldOccluder {
  const local = pointBounds(edges) ?? { x: 0, y: 0, w: 0, h: 0 };
  const occluder: MutableOccluder = {
    geometry: kit.occluderGeometry(edges),
    cullMode: 0,
    onScreen: mutableTransform2D(),
    lightMask: 0,
    bounds: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
  };
  return { local, occluder, listedAt: 0 };
}
