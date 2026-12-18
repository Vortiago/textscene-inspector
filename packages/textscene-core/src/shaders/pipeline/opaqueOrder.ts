import type * as THREE from 'three';
import type { RenderItem } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { compareOpaqueDraws, type OpaqueDrawKey } from '../../godot/rendering/drawSort.js';
import { drawOrderOf } from './drawOrder.js';
import { isOpaqueSentinelOrder, sentinelStepOrder } from './opaqueSentinel.js';
import { compareSurfaceKeys } from '../../godot/rendering/surfaceRepeats.js';
import type { RepeatableDraw } from './repeats/repeatRuns.js';

/** An opaque draw with a stencil state, which Godot's opaque pass draws last (`FLAG_USES_STENCIL`). */
const usesStencil = (item: RenderItem): boolean => item.material.stencilWrite;

/** A sentinel keeps its end of the list, also against a stencil surface in a Group of the same order. */
const stencilRank = (a: RenderItem, b: RenderItem): number =>
  isOpaqueSentinelOrder(a.renderOrder) || isOpaqueSentinelOrder(b.renderOrder)
    ? 0
    : Number(usesStencil(a)) - Number(usesStencil(b));

/** Written only by `godotOpaqueOrder`, which fills both before each comparison. */
const keyOfA: OpaqueDrawKey = { priority: 0, shaderRank: 0, materialRank: 0 };
const keyOfB: OpaqueDrawKey = { priority: 0, shaderRank: 0, materialRank: 0 };

/** Copies the draw order of the material of `item` into `key`, so a comparison allocates nothing. */
function fillKey(key: OpaqueDrawKey, item: RenderItem): OpaqueDrawKey {
  const { priority, shaderRank, materialRank } = drawOrderOf(item.material);
  key.priority = priority;
  key.shaderRank = shaderRank;
  key.materialRank = materialRank;
  return key;
}

/**
 * three's `painterSortStable` with Mobile's stencil rule after groups (`render_forward_mobile.h:347`).
 * @perFrame
 */
function godotOpaqueOrder(a: RenderItem, b: RenderItem): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  const byStencil = stencilRank(a, b);
  if (byStencil !== 0) return byStencil;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const byMaterial = compareOpaqueDraws(fillKey(keyOfA, a), fillKey(keyOfB, b));
  if (byMaterial !== 0) return byMaterial;
  if (isOpaqueSentinelOrder(a.renderOrder)) {
    const byStep = sentinelStepOrder(a.object, b.object);
    if (byStep !== 0) return byStep;
  }
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  if (a.materialVariant !== b.materialVariant) return a.materialVariant - b.materialVariant;
  const byRepeat = compareRepeats(a, b);
  if (byRepeat !== 0) return byRepeat;
  if (a.z !== b.z) return a.z - b.z;
  return a.id - b.id;
}

/**
 * The mesh, surface, depth layer and LOD of two draws of one material, as Godot's `sort_key1` orders them.
 * @perFrame
 */
function compareRepeats(a: RenderItem, b: RenderItem): number {
  const before = (a as RepeatableDraw).repeat;
  const after = (b as RepeatableDraw).repeat;
  return before && after ? compareSurfaceKeys(before.key, after.key) : 0;
}

/** Replaces any opaque sort, also a host's, and moves any `stencilWrite` material. Prepass order is moot. */
export function installGodotOpaqueOrder(renderer: THREE.WebGLRenderer): void {
  renderer.setOpaqueSort(godotOpaqueOrder);
}
