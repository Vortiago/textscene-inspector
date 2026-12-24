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
const NO_INSTANCE = -1;

/** Bumped only by `fillTransparentKeys`, so each list numbers its instances apart from every other. */
let lastList = 0;

/** Each instance's order in the last list that held it. Written only by `instanceOrderOf`. */
const listedOrderOf = perObject((_instance: RepeatInstance | THREE.Object3D) => ({ list: 0, order: 0 }));

// Godot lists instances in its cull's order, and the previewer in the order this render's list meets them.
/**
 * The index in the list of the first draw of `object`'s instance, where the draw at `index` is `object`'s.
 * @perFrame
 */
function instanceOrderOf(object: THREE.Object3D, index: number): number {
  const instance = repeatInstanceOf(object);
  if (!instance) return NO_INSTANCE;
  const listed = listedOrderOf(instance.isShared ? object : instance);
  if (listed.list !== lastList) {
    listed.list = lastList;
    listed.order = index;
  }
  return listed.order;
}

/**
 * Writes the key of each draw once for the render, so the sort computes no depth.
 * @perFrame
 */
export function fillTransparentKeys(draws: readonly TransparentDraw[], view: SortView): void {
  lastList++;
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
    key.priority = drawPriority(draw.renderOrder, drawOrderOf(draw.material));
    key.depth = draw.geometry ? drawSortDepth(draw.object, draw.geometry, view) : 0;
    key.instanceOrder = instanceOrderOf(draw.object, index);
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
