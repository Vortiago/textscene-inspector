import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { compareTransparentDraws, type TransparentDrawKey } from '../../godot/rendering/drawSort.js';
import type { SortView } from '../../godot/rendering/sortDepth.js';
import { drawSortDepth } from './drawDepth.js';
import { drawOrderOf, drawPriority } from './drawOrder.js';
import { drawPlaceOf, godotSurfaceIndexOf } from './drawPlace.js';
import { repeatInstanceOf, type RepeatInstance } from './repeats/repeatSources.js';
import type { SurfaceDraw } from './repeats/surfaceRepeat.js';

/** An item of three's transparent list, with the key `fillTransparentKeys` gives it before the sort. */
export interface TransparentDraw extends SurfaceDraw {
  readonly id: number;
  readonly geometry: THREE.BufferGeometry | null;
  readonly groupOrder: number;
  readonly renderOrder: number;
  transparentKey?: TransparentDrawKey;
}

/** The instance order of a draw of no instance, before every instance's. */
const NO_INSTANCE = 0;

/** Written only by `instanceOrderOf`: the order it gave the last instance it numbered. */
let lastInstanceOrder = NO_INSTANCE;

// Godot lists instances in its cull's order, and the previewer in the order its lists first meet them.
/** An instance's place among the instances of the alpha list. */
const instanceOrderOf = perObject(
  (_instance: RepeatInstance | THREE.Object3D): number => ++lastInstanceOrder
);

/**
 * Writes the key of each draw once for the render, so the sort computes no depth.
 * @perFrame
 */
export function fillTransparentKeys(draws: readonly TransparentDraw[], view: SortView): void {
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    // The item three reuses from render to render keeps its key.
    const key = (draw.transparentKey ??= {
      priority: 0,
      depth: 0,
      instanceOrder: 0,
      surfaceIndex: 0,
      pass: 0,
    });
    const place = drawPlaceOf(draw.object);
    const instance = repeatInstanceOf(draw.object);
    key.priority = drawPriority(draw.renderOrder, drawOrderOf(draw.material));
    key.depth = draw.geometry ? drawSortDepth(draw.object, draw.geometry, view) : 0;
    key.instanceOrder = instance ? instanceOrderOf(instance.isShared ? draw.object : instance) : NO_INSTANCE;
    key.surfaceIndex = godotSurfaceIndexOf(draw.object, draw.group);
    key.pass = place.pass;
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
