import type * as THREE from 'three';
import type { RenderItem } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { compareOpaqueDraws, type OpaqueDrawKey } from '../../godot/rendering/drawSort.js';
import { drawOrderOf } from './drawOrder.js';
import { isOpaqueSentinelOrder, sentinelStepOrder } from './opaqueSentinel.js';
import { compareSurfaceKeys } from '../../godot/rendering/surfaceRepeats.js';
import type { SurfaceRepeat } from './repeats/surfaceRepeat.js';

/** What the opaque order reads of a draw: an item of three's list, or a surface a prepass draws. */
export interface OpaqueDraw {
  readonly object: THREE.Object3D;
  readonly material: THREE.Material;
  readonly groupOrder: number;
  readonly renderOrder: number;
  readonly materialVariant: number;
  readonly z: number;
  readonly repeat?: SurfaceRepeat | null;
}

/** A sentinel keeps its end of the list, also against a stencil surface in a Group of the same order. */
const stencilRank = (a: OpaqueDraw, b: OpaqueDraw): number =>
  isOpaqueSentinelOrder(a.renderOrder) || isOpaqueSentinelOrder(b.renderOrder)
    ? 0
    : Number(a.material.stencilWrite) - Number(b.material.stencilWrite);

/** Written only by `compareMaterialOrder`, which fills both before each comparison. */
const keyOfA: OpaqueDrawKey = { priority: 0, shaderRank: 0, materialRank: 0 };
const keyOfB: OpaqueDrawKey = { priority: 0, shaderRank: 0, materialRank: 0 };

/** Copies the draw order of `material` into `key`, so a comparison allocates nothing. */
function fillKey(key: OpaqueDrawKey, material: THREE.Material): OpaqueDrawKey {
  const { priority, shaderRank, materialRank } = drawOrderOf(material);
  key.priority = priority;
  key.shaderRank = shaderRank;
  key.materialRank = materialRank;
  return key;
}

/**
 * The priority, shader and material ranks of two materials, as Godot's opaque sort key orders them.
 * @perFrame
 */
function compareMaterialOrder(a: THREE.Material, b: THREE.Material): number {
  return compareOpaqueDraws(fillKey(keyOfA, a), fillKey(keyOfB, b));
}

/**
 * three's `painterSortStable` with Mobile's stencil rule after groups (`render_forward_mobile.h:347`).
 * @perFrame
 */
export function compareOpaqueOrder(a: OpaqueDraw, b: OpaqueDraw): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  const byStencil = stencilRank(a, b);
  if (byStencil !== 0) return byStencil;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const byMaterial = compareMaterialOrder(a.material, b.material);
  if (byMaterial !== 0) return byMaterial;
  if (isOpaqueSentinelOrder(a.renderOrder)) {
    const byStep = sentinelStepOrder(a.object, b.object);
    if (byStep !== 0) return byStep;
  }
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  if (a.materialVariant !== b.materialVariant) return a.materialVariant - b.materialVariant;
  const byRepeat = a.repeat && b.repeat ? compareSurfaceKeys(a.repeat.key, b.repeat.key) : 0;
  if (byRepeat !== 0) return byRepeat;
  return a.z - b.z;
}

/** @perFrame */
function godotOpaqueOrder(a: RenderItem, b: RenderItem): number {
  return compareOpaqueOrder(a, b) || a.id - b.id;
}

/** Replaces any opaque sort, also a host's, and moves any `stencilWrite` material. */
export function installGodotOpaqueOrder(renderer: THREE.WebGLRenderer): void {
  renderer.setOpaqueSort(godotOpaqueOrder);
}
