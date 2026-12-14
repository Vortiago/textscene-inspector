import * as THREE from 'three';
import {
  copyTransform2DInto,
  equalTransform2D,
  mutableTransform2D,
  transform2DXformInto,
  type MutableTransform2D,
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
import { sameLightInputs, writeLightTransform } from './lightKey.js';
import type { ShadowedLight } from './lightRows.js';
import type { ShadowCaster } from './shadowCasterRegistry.js';
import { directionalOccludersInto, pointOccludersInto, type FrameOccluder } from './shadowCulls.js';
import { drawsWithout, withFrameStep } from '../frameProfile/frameProfile.js';
import { warnWithoutFloatColour } from './floatColourWarning.js';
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
  private readonly lightsKey = new LightKey();
  private readonly pointIndices: number[] = [];
  /** Only a successful draw leaves the texture in sync with the retained placements and light values. */
  private atlasValid = false;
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
      this.atlasValid = false;
      this.readAtlas(null, size);
      return;
    }
    const valid = this.atlasValid;
    this.atlasValid = false;
    const castersChanged = this.listOccluders(casters, view, kit);
    const clip = clipRectInto(this.clip, view);
    const lightsChanged = this.lightsKey.update(size, clip, shadowed);
    if (valid && !castersChanged && !lightsChanged) {
      this.atlasValid = true;
      return;
    }
    const inputs = { size, clip, shadowed, occluders: this.occluders };
    warnWithoutFloatColour(gl, 'shadows');
    const atlas = this.atlasOf(size, kit);
    let shadows: LightShadow[] = [];
    withFrameStep(gl, '2D shadow atlas', () => (shadows = drawAtlas(gl, atlas, inputs, this.pointIndices)));
    this.rows = new Map(
      shadowed.map(({ ordinal, light }, index) => [
        ordinal,
        lightShadowRow(shadows[index]!, shadowTermOf(light), size),
      ])
    );
    this.readAtlas(atlas.texture, size);
    this.atlasValid = true;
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
    this.atlasValid = false;
    truncate(this.occluders, 0);
    this.rows.clear();
    for (const { occluder } of this.held.values()) occluder.geometry.dispose();
    this.held.clear();
  }

  /** A change to any visible caster or their submission order invalidates the atlas. @perFrame */
  private listOccluders(casters: readonly ShadowCaster[], view: TargetView, kit: ShadowAtlasKit): boolean {
    const { held, occluders } = this;
    let changed = false;
    const render = ++this.renders;
    let listed = 0;
    for (let index = 0; index < casters.length; index++) {
      const caster = casters[index]!;
      const isVisible = visibleInTree(caster.object);
      let kept = held.get(caster.edges);
      // A hidden caster keeps the quads it has, and builds none until it shows.
      if (!kept && isVisible) held.set(caster.edges, (kept = newHeldOccluder(caster.edges, kit)));
      if (!kept) continue;
      if (isVisible) {
        if (updateOccluder(kept, caster, view) || occluders[listed] !== kept.occluder) changed = true;
        occluders[listed++] = kept.occluder;
      }
      kept.listedAt = render;
    }
    if (listed !== occluders.length) changed = true;
    truncate(occluders, listed);
    held.forEach(this.releaseUnlisted);
    return changed;
  }

  private readonly releaseUnlisted = (kept: HeldOccluder, edges: Float32Array): void => {
    if (kept.listedAt === this.renders) return;
    kept.occluder.geometry.dispose();
    this.held.delete(edges);
  };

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

/** Rewritten for each directional light, which the atlas draws before the next one. */
const directionalScratch: ShadowOccluder[] = [];

/** Each shadowed light's place in `atlas`, drawn from `inputs`. */
function drawAtlas(
  gl: THREE.WebGLRenderer,
  atlas: CanvasShadowAtlas,
  inputs: AtlasInputs,
  pointIndices: number[]
): LightShadow[] {
  const { clip, shadowed, occluders } = inputs;
  const shadows: LightShadow[] = [];
  atlas.drawing(gl, () => {
    atlas.setOccluders(occluders);
    shadowed.forEach(({ light }, index) => {
      shadows.push(
        light.kind === 'point'
          ? atlas.drawPositional(
              gl,
              index,
              light,
              occluders,
              pointOccludersInto(pointIndices, light, occluders)
            )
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

/** Size, clip and count. Each point light adds nine values, a transform and four corners. */
const HEADER_WORDS = 6;
const MAX_LIGHT_WORDS = 9 + 6 + 8;

/** Lights reuse their objects across edits. Compare each live scalar with the last draw. */
class LightKey {
  private previous = new Float64Array(0);
  private next = new Float64Array(0);
  private usedWords = 0;

  /** @perFrame */
  update(size: number, clip: Rect2, shadowed: readonly ShadowedEntry[]): boolean {
    const words = HEADER_WORDS + shadowed.length * MAX_LIGHT_WORDS;
    if (this.next.length < words) this.grow(Math.max(words, this.next.length * 2));
    const next = this.next;
    let at = 0;
    next[at++] = size;
    next[at++] = clip.x;
    next[at++] = clip.y;
    next[at++] = clip.w;
    next[at++] = clip.h;
    next[at++] = shadowed.length;
    for (let i = 0; i < shadowed.length; i++) {
      const { ordinal, light } = shadowed[i]!;
      const { shadow } = light.term;
      next[at++] = ordinal;
      next[at++] = light.kind === 'point' ? 1 : 0;
      next[at++] = light.kind === 'point' ? light.radius : light.term.maxDistance;
      next[at++] = shadow.itemCullMask;
      next[at++] = shadow.filterSmooth;
      const color = shadow.color;
      next[at++] = color.r;
      next[at++] = color.g;
      next[at++] = color.b;
      next[at++] = color.a;
      writeLightTransform(next, at, light.onScreen);
      at += 6;
      // A changed texture_offset alone can move the culling rect.
      if (light.kind === 'point') {
        for (let j = 0; j < light.rect.length; j++) {
          const point = light.rect[j]!;
          next[at++] = point.x;
          next[at++] = point.y;
        }
      }
    }
    if (this.usedWords === at && sameLightInputs(this.previous, next, at)) return false;
    this.usedWords = at;
    this.next = this.previous;
    this.previous = next;
    return true;
  }

  /** @notPerFrame Only a larger set of shadowed lights grows the buffers. */
  private grow(words: number): void {
    this.next = new Float64Array(words);
    this.previous = new Float64Array(words);
    this.usedWords = 0;
  }
}

function shadowTermOf({ term }: ShadowedLight): { color: LightShadowRow['color']; smooth: number } {
  return { color: term.shadow.color, smooth: term.shadow.filterSmooth };
}

const localCorner: Vector2 = { x: 0, y: 0 };
const placement = mutableTransform2D();

/** Only a changed placement moves the four corners of the local bounds (`renderer_viewport.cpp:528-548`). */
function updateOccluder(kept: HeldOccluder, caster: ShadowCaster, view: TargetView): boolean {
  const { occluder, local } = kept;
  caster.object.updateWorldMatrix(true, false);
  onScreenInto(placement, view, caster.object);
  const moved = kept.listedAt === 0 || !equalTransform2D(placement, occluder.onScreen);
  if (moved) {
    copyTransform2DInto(occluder.onScreen, placement);
    const { x, y, w, h } = local;
    boundsCorner(occluder, 0, x, y);
    boundsCorner(occluder, 1, x + w, y);
    boundsCorner(occluder, 2, x + w, y + h);
    boundsCorner(occluder, 3, x, y + h);
  }
  const changed =
    moved || occluder.cullMode !== caster.cullMode || occluder.lightMask !== caster.occluderLightMask;
  occluder.cullMode = caster.cullMode;
  occluder.lightMask = caster.occluderLightMask;
  return changed;
}

function boundsCorner(occluder: MutableOccluder, corner: number, x: number, y: number): void {
  localCorner.x = x;
  localCorner.y = y;
  transform2DXformInto(occluder.bounds[corner]!, occluder.onScreen, localCorner);
}

/**
 * The quads and Godot-local bounds of a caster's `edges`.
 * @notPerFrame Only a new polygon's first visible draw creates its geometry.
 */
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
