import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { maxOf } from '../../../godot/math/extremes.js';
import {
  POSITIONAL_SHADOW_ATLAS_DEPTH_BITS,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import {
  ROOT_POSITIONAL_SHADOW_ATLAS,
  VIEWPORT_POSITIONAL_SHADOW_ATLAS,
} from '../../../godot/scene/viewport.js';
import { setCasterScreenSide } from '../../pipeline/casterScreen.js';
import { createShadowAtlas } from '../filter/atlasTarget.js';
import type { LightShadowInternals } from '../sharedAtlasShadow.js';

/** The 16-bit depth Godot's atlas stores, in three's type for it. */
const DEPTH_TYPE =
  POSITIONAL_SHADOW_ATLAS_DEPTH_BITS === 16 ? THREE.UnsignedShortType : THREE.UnsignedIntType;

/** `Less` for Godot's reversed `GREATER` (`scene_shader_forward_clustered.cpp:995-1001`). */
function createAtlas(size: number): THREE.WebGLRenderTarget {
  return createShadowAtlas({
    name: 'PositionalShadowAtlas',
    size,
    type: DEPTH_TYPE,
    compare: THREE.LessCompare,
  });
}

/** The atlas's side while no viewport holds it: lit programs sample it with no slot drawn. */
const UNHELD_SIZE = 1;

// Budget one default root plus a SubViewport (scene_tree.cpp:2130, viewport.h:305).
const SUBVIEWPORT_TEXELS = VIEWPORT_POSITIONAL_SHADOW_ATLAS.size ** 2;
const MAX_RESIDENT_TEXELS = ROOT_POSITIONAL_SHADOW_ATLAS.size ** 2 + SUBVIEWPORT_TEXELS;

interface AtlasView {
  side: number;
  readers: ColourReaders;
  readEpoch: number;
}

/** Keep late readers for one frame without walking the holders or waiting for a paused view to return. */
class ColourReaders {
  private frame = 0;
  private epoch = 1;
  private current = 0;
  private previous = 0;

  get any(): boolean {
    return this.current + this.previous > 0;
  }

  /** @perFrame */
  set(view: AtlasView, reads: boolean, frame = this.frame): void {
    if (frame !== this.frame) {
      const consecutive = frame === this.frame + 1;
      this.previous = consecutive ? this.current : 0;
      this.current = 0;
      // A frame jump or clock restart drops both generations, even when a stale holder leaves next.
      this.epoch += consecutive ? 1 : 2;
      this.frame = frame;
    }
    if (view.readEpoch === this.epoch) {
      if (reads) return;
      this.current--;
    } else if (view.readEpoch === this.epoch - 1) this.previous--;
    view.readEpoch = reads ? this.epoch : -1;
    if (reads) this.current++;
  }
}

/** @notPerFrame a table is made when a target enters the pool or replaces an evicted target */
function canvasReaders() {
  return perObject((_canvas: object) => new ColourReaders());
}

interface Atlas {
  readonly target: THREE.WebGLRenderTarget;
  readonly views: Map<object, AtlasView>;
  readersFor: ReturnType<typeof canvasReaders>;
  // Removing many views of one size should scan the distinct sizes only once.
  readonly counts: Map<number, number>;
  writer: object | null;
  build: number;
  generation: number;
}

let builds = 0;
let generations = 0;

/** @notPerFrame grows only when a viewport first gets storage */
function newAtlas(side: number): Atlas {
  return {
    target: createAtlas(side),
    views: new Map(),
    readersFor: canvasReaders(),
    counts: new Map(),
    writer: null,
    build: ++builds,
    generation: 0,
  };
}

/** An app can bind the textures before the first fit. The first viewport keeps those bindings. */
let active = newAtlas(UNHELD_SIZE);
const pool = [active];

/** @perFrame */
export function positionalShadowAtlasDepth(): THREE.DepthTexture {
  return active.target.depthTexture!;
}

/** @perFrame */
export function positionalShadowAtlasColour(): THREE.Texture {
  return active.target.texture;
}

/** @perFrame */
export function positionalShadowAtlas(): THREE.WebGLRenderTarget {
  return active.target;
}

/** Charging at least a SubViewport also bounds the number of small targets. */
function charge(side: number): number {
  return Math.max(SUBVIEWPORT_TEXELS, side * side);
}

function availableTexels(): number {
  let remaining = MAX_RESIDENT_TEXELS;
  for (let index = 0; index < pool.length; index++) remaining -= charge(pool[index]!.target.width);
  return remaining;
}

function takeAtlas(side: number): Atlas {
  if (!pool[0]!.views.size) return pool[0]!;
  const requested = charge(side);
  let needed = requested - availableTexels();
  if (needed <= 0) {
    const atlas = newAtlas(side);
    pool.push(atlas);
    return atlas;
  }
  let replacement: Atlas | undefined;
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    if (atlas.target.width === side) return atlas;
    if (charge(atlas.target.width) === requested) replacement = atlas;
  }
  if (replacement) return replacement;

  // An oversized atlas takes the pool alone. Smaller views use their own texel rectangles in it.
  while (pool.length > 1) {
    const last = pool[pool.length - 1]!;
    needed -= charge(last.target.width);
    if (needed <= 0) {
      // The displaced small views can join the remaining small target on their next fits.
      last.views.clear();
      last.readersFor = canvasReaders();
      last.counts.clear();
      return last;
    }
    pool.pop();
    last.target.dispose();
  }
  return pool[0]!;
}

function resize(atlas: Atlas, side: number): void {
  atlas.target.setSize(side, side);
  atlas.build = ++builds;
  atlas.writer = null;
}

function select(atlas: Atlas, holder: object, side: number): void {
  active = atlas;
  if (atlas.writer !== holder) {
    atlas.writer = holder;
    setCasterScreenSide(atlas.target, side);
    atlas.generation = ++generations;
  }
  // Start this view's fit with no reader. A hidden light can keep a slot but miss the render list.
  setPositionalColourReader(false);
}

/** @perFrame */
export function holdPositionalShadowAtlas(holder: object, size: number): void {
  const side = Math.max(UNHELD_SIZE, size);
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    const held = atlas.views.get(holder);
    if (held === undefined) continue;
    // A shared view can keep its maps again once a larger viewport leaves.
    if (held.side === side && (atlas.views.size === 1 || availableTexels() < charge(side))) {
      return select(atlas, holder, side);
    }
    detach(atlas, index, holder, held);
    break;
  }
  const atlas = takeAtlas(side);
  atlas.views.set(holder, { side, readers: atlas.readersFor(atlas.target), readEpoch: -1 });
  atlas.counts.set(side, (atlas.counts.get(side) ?? 0) + 1);
  if (side > atlas.target.width) resize(atlas, side);
  select(atlas, holder, side);
}

/** @notPerFrame only when a viewport drops its last light, leaves, or takes a different target */
function detach(atlas: Atlas, index: number, holder: object, view: AtlasView): void {
  const { side, readers } = view;
  readers.set(view, false);
  atlas.views.delete(holder);
  if (atlas.writer === holder) atlas.writer = null;
  const left = atlas.counts.get(side)! - 1;
  if (left) {
    atlas.counts.set(side, left);
    return;
  }
  atlas.counts.delete(side);
  if (atlas.views.size) {
    if (side === atlas.target.width) resize(atlas, maxOf(atlas.counts.keys()));
  } else if (pool.length > 1) {
    pool[index] = pool[pool.length - 1]!;
    pool.pop();
    atlas.target.dispose();
    if (atlas === active) active = pool[0]!;
  } else {
    if (atlas.target.width === UNHELD_SIZE) atlas.target.dispose();
    resize(atlas, UNHELD_SIZE);
  }
}

/** @perFrame */
export function releasePositionalShadowAtlas(holder: object): void {
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    const view = atlas.views.get(holder);
    if (view) return detach(atlas, index, holder, view);
  }
}

// The active viewport can add or drop a reader without replacing the other viewports on this target.
/** @perFrame */
export function setPositionalColourReader(readsColour: boolean, frame?: number, canvas?: object): void {
  const view = active.writer && active.views.get(active.writer);
  if (!view) return;
  if (canvas) {
    const readers = active.readersFor(canvas);
    if (readers !== view.readers) {
      view.readers.set(view, false);
      view.readers = readers;
    }
  }
  view.readers.set(view, readsColour, frame);
}

// Without a writer the pass has only its own readers, even if other views still hold the target.
/** @perFrame */
export function positionalColourRead(): boolean {
  return active.writer !== null && active.views.get(active.writer)!.readers.any;
}

/** @perFrame */
export function positionalShadowAtlasBuild(): number {
  return active.build;
}

/**
 * A different writer invalidates the slots without rebuilding the framebuffer.
 * @perFrame
 */
export function positionalShadowAtlasGeneration(): number {
  return active.generation;
}

/** Points `shadow` at `slot` and writes its rectangle into `slotRect` (r187 `WebGLShadowMap.js:172-285`). */
export function drawIntoAtlasSlot(
  shadow: THREE.LightShadow & LightShadowInternals,
  slot: PositionalShadowSlot,
  slotRect: THREE.Vector4
): void {
  shadow.map = positionalShadowAtlas();
  const atlasSize = shadow.map.width;
  shadow.mapSize.set(slot.size, slot.size);
  shadow._frameExtents.set(atlasSize / slot.size, atlasSize / slot.size);
  slotRect.set(slot.x / slot.size, slot.y / slot.size, 1, 1);
  shadow._viewports[0]!.copy(slotRect);
}
