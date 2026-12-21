import * as THREE from 'three';
import {
  POSITIONAL_SHADOW_ATLAS_DEPTH_BITS,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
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

interface Atlas {
  readonly target: THREE.WebGLRenderTarget;
  build: number;
}

/** An app can bind the textures before the first fit. The first viewport keeps those bindings. */
const first: Atlas = { target: createAtlas(UNHELD_SIZE), build: 0 };
const holders = new Map<object, Atlas>();

/** Each fit selects the viewport about to draw (renderer_viewport.cpp:961). */
let active = first;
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

/** @notPerFrame another viewport takes GPU memory only when a light first gets a slot */
function newAtlas(size: number): Atlas {
  return { target: createAtlas(size), build: ++builds };
}

/** A viewport must not overwrite a second camera's clean slots. */
export function holdPositionalShadowAtlas(holder: object, size: number): void {
  const side = Math.max(UNHELD_SIZE, size);
  let held = holders.get(holder);
  if (!held) {
    held = holders.size ? newAtlas(side) : first;
    holders.set(holder, held);
  }
  active = held;
  if (held.target.width !== side) {
    held.target.setSize(side, side);
    held.build = ++builds;
  }
}

export function releasePositionalShadowAtlas(holder: object): void {
  const held = holders.get(holder);
  if (!held) return;
  holders.delete(holder);
  if (held === first && held.target.width !== UNHELD_SIZE) held.target.setSize(UNHELD_SIZE, UNHELD_SIZE);
  else held.target.dispose();
  held.build = ++builds;
  if (held === active) active = holders.values().next().value ?? first;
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
