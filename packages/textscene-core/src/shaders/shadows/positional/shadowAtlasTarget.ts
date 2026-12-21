import * as THREE from 'three';
import {
  POSITIONAL_SHADOW_ATLAS_DEPTH_BITS,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import {
  ROOT_POSITIONAL_SHADOW_ATLAS,
  VIEWPORT_POSITIONAL_SHADOW_ATLAS,
} from '../../../godot/scene/viewport.js';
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

interface Atlas {
  readonly target: THREE.WebGLRenderTarget;
  holder: object | null;
  build: number;
}

/** An app can bind the textures before the first fit. The first viewport keeps those bindings. */
let active: Atlas = { target: createAtlas(UNHELD_SIZE), holder: null, build: 0 };
const pool = [active];
let builds = 0;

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

/** @notPerFrame grows only while there is room for another viewport */
function newAtlas(side: number): Atlas {
  const atlas = { target: createAtlas(side), holder: null, build: 0 };
  pool.push(atlas);
  return atlas;
}

/** Charging at least a SubViewport also bounds the number of small targets. */
function charge(side: number): number {
  return Math.max(SUBVIEWPORT_TEXELS, side * side);
}

function takeAtlas(side: number): Atlas {
  const requested = charge(side);
  let needed = requested;
  let replacement: Atlas | undefined;
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    if (!atlas.holder) return atlas;
    const cost = charge(atlas.target.width);
    needed += cost;
    if (cost === requested && replacement?.target.width !== side) replacement = atlas;
  }
  if (needed <= MAX_RESIDENT_TEXELS) return newAtlas(side);
  if (replacement) return replacement;

  // A single oversized atlas takes the pool alone, at the authored resolution.
  while (pool.length > 1) {
    const last = pool[pool.length - 1]!;
    needed -= charge(last.target.width);
    if (needed <= MAX_RESIDENT_TEXELS) return last;
    pool.pop();
    last.target.dispose();
  }
  return pool[0]!;
}

/** @perFrame */
export function holdPositionalShadowAtlas(holder: object, size: number): void {
  const side = Math.max(UNHELD_SIZE, size);
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    if (atlas.holder !== holder) continue;
    if (atlas.target.width === side) {
      active = atlas;
      return;
    }
    releasePositionalShadowAtlas(holder);
    break;
  }
  active = takeAtlas(side);
  active.holder = holder;
  if (active.target.width !== side) active.target.setSize(side, side);
  // A new owner must redraw even if the attachments fit without a resize.
  active.build = ++builds;
}

/** @perFrame */
export function releasePositionalShadowAtlas(holder: object): void {
  for (let index = 0; index < pool.length; index++) {
    const atlas = pool[index]!;
    if (atlas.holder !== holder) continue;
    if (pool.length > 1) {
      pool[index] = pool[pool.length - 1]!;
      pool.pop();
      atlas.target.dispose();
      if (atlas === active) active = pool[0]!;
    } else {
      atlas.holder = null;
      if (atlas.target.width !== UNHELD_SIZE) atlas.target.setSize(UNHELD_SIZE, UNHELD_SIZE);
      else atlas.target.dispose();
      atlas.build = ++builds;
    }
    return;
  }
}

/** @perFrame */
export function positionalShadowAtlasBuild(): number {
  return active.build;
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
