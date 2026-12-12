/**
 * Draws the canvas items of one scene whose paint-order key (`canvasPaintOrder.ts`) lies in a window.
 * A sub-viewport under BG_CANVAS draws its canvas in two parts, the layers behind its 3D render and
 * the layers over it, from one scene.
 */

import * as THREE from 'three';

const DEFAULT_CAMERA_LAYER = 0;

/** Marks an object whose subtree draws over every canvas layer, as the copy of the world does. */
export const OVER_EVERY_LAYER = 'overEveryLayer';

/**
 * The key of `object` as three takes it: the `renderOrder` of the nearest Group above it, given
 * `inherited`, its parent's. A subtree marked {@link OVER_EVERY_LAYER} keeps an infinite key all
 * the way down.
 * @perFrame
 */
export function canvasKeyOf(object: THREE.Object3D, inherited: number): number {
  if (inherited === Number.POSITIVE_INFINITY || object.userData[OVER_EVERY_LAYER]) {
    return Number.POSITIVE_INFINITY;
  }
  // A CanvasLayer is no item and has no sequence (`canvasRootRanges`), so its group's order is NaN.
  return object instanceof THREE.Group && !Number.isNaN(object.renderOrder) ? object.renderOrder : inherited;
}

/**
 * Runs `draw` with the objects of `scene` whose key `inWindow` rejects off the default camera layer,
 * and puts them back after it. A layer, not `visible`, so a rejected object keeps its children.
 * @perFrame
 */
export function drawCanvasKeys<T, A>(
  scene: THREE.Object3D,
  inWindow: (key: number) => boolean,
  draw: (arg: A) => T,
  arg?: A
): T {
  const rejected: THREE.Object3D[] = [];
  rejectKeysOutside(scene, 0, inWindow, rejected);
  return drawThenRestore(rejected, draw, arg as A);
}

/** @perFrame */
function rejectKeysOutside(
  object: THREE.Object3D,
  inherited: number,
  inWindow: (key: number) => boolean,
  rejected: THREE.Object3D[]
): void {
  const key = canvasKeyOf(object, inherited);
  rejectUnless(object, inWindow(key), rejected);
  for (let child = 0; child < object.children.length; child++)
    rejectKeysOutside(object.children[child]!, key, inWindow, rejected);
}

/** The objects of a scene in walk order, each with its key and the keys its subtree holds. */
export interface KeyedObjects {
  objects: readonly THREE.Object3D[];
  keys: readonly number[];
  /** The index after the last descendant of each object. */
  ends: readonly number[];
  /** The lowest and the highest key in each object's subtree, itself included. */
  minKeys: readonly number[];
  maxKeys: readonly number[];
}

/**
 * Whether `key` is below `to`; a span that ends at infinity holds the infinite key of OVER_EVERY_LAYER.
 * @perFrame
 */
function isBefore(key: number, to: number): boolean {
  return key < to || to === Number.POSITIVE_INFINITY;
}

/**
 * {@link drawCanvasKeys} over objects already keyed, for the keys `[from, to)` that `admits` lets
 * through. A subtree with no key in the span is hidden, so the render skips it whole: a frame with
 * a span for each clipping group would walk the scene once for each otherwise. `range` limits the
 * walk to a subtree that `draw` alone draws.
 * @perFrame
 */
export function drawKeyedObjects<T, A>(
  { objects, keys, ends, minKeys, maxKeys }: KeyedObjects,
  step: { from: number; to: number; admits: (key: number) => boolean },
  draw: (arg: A) => T,
  arg?: A,
  { start = 0, end = objects.length } = {}
): T {
  const { from, to } = step;
  const rejected: THREE.Object3D[] = [];
  const hidden: THREE.Object3D[] = [];
  for (let i = start; i < end;) {
    const object = objects[i]!;
    if (maxKeys[i]! < from || !isBefore(minKeys[i]!, to)) {
      if (object.visible) {
        object.visible = false;
        hidden.push(object);
      }
      i = ends[i]!;
      continue;
    }
    const key = keys[i]!;
    rejectUnless(object, key >= from && isBefore(key, to) && step.admits(key), rejected);
    i++;
  }
  try {
    return draw(arg as A);
  } finally {
    for (let i = 0; i < rejected.length; i++) rejected[i]!.layers.enable(DEFAULT_CAMERA_LAYER);
    for (let i = 0; i < hidden.length; i++) hidden[i]!.visible = true;
  }
}

/**
 * Takes `object` off the default camera layer unless `isInWindow`, and lists it in `rejected`.
 * @perFrame
 */
function rejectUnless(object: THREE.Object3D, isInWindow: boolean, rejected: THREE.Object3D[]): void {
  if (isInWindow || !object.layers.isEnabled(DEFAULT_CAMERA_LAYER)) return;
  object.layers.disable(DEFAULT_CAMERA_LAYER);
  rejected.push(object);
}

/** @perFrame */
function drawThenRestore<T, A>(rejected: readonly THREE.Object3D[], draw: (arg: A) => T, arg: A): T {
  try {
    return draw(arg);
  } finally {
    for (let i = 0; i < rejected.length; i++) rejected[i]!.layers.enable(DEFAULT_CAMERA_LAYER);
  }
}
