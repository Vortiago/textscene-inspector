import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import {
  copyTransform2DInto,
  multiplyTransform2DInto,
  mutableTransform2D,
  transform2DBasisXformInto,
  TRANSFORM2D_IDENTITY,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../godot/math/transform2d';
import { snapOrigin } from '../godot/rendering/pixelSnap';
import type { TscnNode } from '../parser/types';
import type { PlacedItem } from './canvasItemPass/placedItemsBetween';
import { ysortsChildren } from './canvasPaintOrder';
import { screenTransformInto } from './canvasShader/sceneScreen';
import { multiplyByLocal, pushCanvasChain } from './node2dTransform';
import { rootOf } from './worldMatrixFrame';

/** What an object of the drawn tree is to Godot's cull. An object with no step only moves the next item. */
type CanvasStep = 'item' | 'ySortingItem' | 'repeatCopy' | 'skippedItems';

/** `userData` of an object whose matrix ends the transform of one canvas item. */
export type CanvasStepUserData = Readonly<Record<string, unknown>> & { readonly canvasStep: CanvasStep };

const stepUserData = (canvasStep: CanvasStep): CanvasStepUserData => Object.freeze({ canvasStep });

/** `userData` of an object that places an item without `y_sort_enabled`. */
export const CANVAS_ITEM_USER_DATA = stepUserData('item');
const Y_SORTING_ITEM_USER_DATA = stepUserData('ySortingItem');
/** `userData` of a group that moves one copy of a repeat source's children. */
export const REPEAT_COPY_USER_DATA = stepUserData('repeatCopy');

/**
 * The `userData` of the object that places the canvas item of `node`.
 *
 * @canonical The userData of the object that places a canvas item
 */
export function canvasItemUserData(node: TscnNode): CanvasStepUserData {
  return ysortsChildren(node) ? Y_SORTING_ITEM_USER_DATA : CANVAS_ITEM_USER_DATA;
}

type SkippedItemsUserData = CanvasStepUserData & { readonly items: readonly PlacedItem[] };

/** `userData` of one object that stands for `items`, outermost first, and has their product as its matrix. */
export function skippedItemsUserData(items: readonly PlacedItem[]): SkippedItemsUserData {
  return { canvasStep: 'skippedItems', items };
}

/** @perFrame */
const canvasStepOf = (object: THREE.Object3D) => object.userData.canvasStep as CanvasStep | undefined;

// Written only by `snappedCanvasTransformInto` and `placeItemInto`, and read back before it returns.
const chain: THREE.Object3D[] = [];
const screen = mutableTransform2D();
const local = mutableTransform2D();
const repeatOffset = { x: 0, y: 0 };

// renderer_canvas_cull.cpp:347-366
/**
 * `canvasTransformInto` in a viewport that snaps 2D transforms to pixels.
 * @perFrame
 */
export function snappedCanvasTransformInto(
  out: MutableTransform2D,
  object: THREE.Object3D
): MutableTransform2D {
  const canvas = pushCanvasChain(chain, object);
  // renderer_canvas_cull.cpp:82
  screenTransformInto(screen, rootOf(object), canvas);
  copyTransform2DInto(out, screen);
  copyTransform2DInto(local, TRANSFORM2D_IDENTITY);
  repeatOffset.x = 0;
  repeatOffset.y = 0;
  let isParentSorting = false;
  for (let index = chain.length - 1; index >= 0; index--) {
    const link = chain[index]!;
    const step = canvasStepOf(link);
    if (step === 'repeatCopy') {
      // renderer_canvas_render_rd.cpp:2260-2262
      repeatOffset.x = link.position.x;
      repeatOffset.y = 0 - link.position.y;
      transform2DBasisXformInto(repeatOffset, out, repeatOffset);
      continue;
    }
    if (step === 'skippedItems') {
      const { items } = link.userData as SkippedItemsUserData;
      for (let at = 0; at < items.length; at++) {
        multiplyTransform2DInto(local, local, items[at]!.local);
        placeItemInto(out, isParentSorting);
        isParentSorting = items[at]!.ySortEnabled;
      }
      continue;
    }
    multiplyByLocal(local, link);
    if (!step) continue;
    placeItemInto(out, isParentSorting);
    isParentSorting = step === 'ySortingItem';
  }
  truncate(chain, 0);
  out.tx += repeatOffset.x;
  out.ty += repeatOffset.y;
  multiplyTransform2DInto(out, out, local);
  return takenFromTarget(out, screen);
}

// renderer_canvas_cull.cpp:126-130
/**
 * Moves `out` from an item to its child at `local`, and starts `local` again.
 * @perFrame
 */
function placeItemInto(out: MutableTransform2D, isParentSorting: boolean): void {
  if (!isParentSorting) snapOrigin(out);
  snapOrigin(local);
  multiplyTransform2DInto(out, out, local);
  copyTransform2DInto(local, TRANSFORM2D_IDENTITY);
}

// renderer_canvas_render_rd.cpp:2234
/**
 * `drawn` in the canvas `screen` maps to the target. In doubles: a float moves a half pixel off its tie.
 * @perFrame
 */
function takenFromTarget(drawn: MutableTransform2D, screen: Transform2DColumns): MutableTransform2D {
  const det = screen.a * screen.d - screen.b * screen.c;
  if (det === 0 || !Number.isFinite(det)) return drawn;
  const { a, b, c, d } = drawn;
  const x = drawn.tx - screen.tx;
  const y = drawn.ty - screen.ty;
  drawn.a = (screen.d * a - screen.c * b) / det;
  drawn.b = (screen.a * b - screen.b * a) / det;
  drawn.c = (screen.d * c - screen.c * d) / det;
  drawn.d = (screen.a * d - screen.b * c) / det;
  drawn.tx = (screen.d * x - screen.c * y) / det;
  drawn.ty = (screen.a * y - screen.b * x) / det;
  return drawn;
}
