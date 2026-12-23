import type * as THREE from 'three';
import { compareTransparentDraws, type TransparentDrawKey } from '../../godot/rendering/drawSort.js';
import type { SortView } from '../../godot/rendering/sortDepth.js';
import { drawSortDepth } from './drawDepth.js';
import { drawOrderOf, drawPriority } from './drawOrder.js';
import { drawPassOf, drawSurfaceIndexOf } from './drawPlace.js';
import type { SurfaceDraw } from './repeats/surfaceRepeat.js';

/** An item of three's transparent list, with the key `fillTransparentKeys` gives it before the sort. */
export interface TransparentDraw extends SurfaceDraw {
  readonly id: number;
  readonly geometry: THREE.BufferGeometry | null;
  readonly groupOrder: number;
  readonly renderOrder: number;
  transparentKey?: TransparentDrawKey;
}

/**
 * Writes the key of each draw once for the render, so the sort computes no depth.
 * @perFrame
 */
export function fillTransparentKeys(draws: readonly TransparentDraw[], view: SortView): void {
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    // The item three reuses from render to render keeps its key.
    const key = (draw.transparentKey ??= { priority: 0, depth: 0, surfaceIndex: 0, pass: 0 });
    key.priority = drawPriority(draw.renderOrder, drawOrderOf(draw.material));
    key.depth = draw.geometry ? drawSortDepth(draw.object, draw.geometry, view) : 0;
    key.surfaceIndex = drawSurfaceIndexOf(draw.object, draw.group);
    key.pass = drawPassOf(draw.object);
  }
}

/**
 * three's group order, then Godot's alpha order, then the object id where Godot's order is not fixed.
 * @perFrame
 */
function compareTransparentOrder(a: TransparentDraw, b: TransparentDraw): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  return compareTransparentDraws(a.transparentKey!, b.transparentKey!) || a.id - b.id;
}

/**
 * Replaces any transparent sort, also a host's. `installListRepeats` fills the keys it reads.
 * @canonical Sort a renderer's alpha draws in Godot's order
 */
export function installGodotTransparentOrder(renderer: THREE.WebGLRenderer): void {
  renderer.setTransparentSort(compareTransparentOrder);
}
