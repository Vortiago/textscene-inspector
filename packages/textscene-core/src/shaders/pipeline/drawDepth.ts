import * as THREE from 'three';
import { instanceSortDepth, type InstanceSorting, type SortView } from '../../godot/rendering/sortDepth.js';
import { DEFAULT_SORTING } from '../../godot/scene/geometryInstance.js';
import { instanceWorldBox, repeatInstanceOf, type RepeatInstance } from './repeats/repeatSources.js';
import { transformBox } from './transformBox.js';

/** Scratch, written only by `drawSortDepth`: the instance it measures, overwritten by the next. */
const measured: { box: THREE.Box3; origin: THREE.Vector3; sorting: InstanceSorting } = {
  box: new THREE.Box3(),
  origin: new THREE.Vector3(),
  sorting: DEFAULT_SORTING,
};

/** Scratch, written only by `nodePose`: the node's world transform. */
const nodeMatrix = new THREE.Matrix4();

/**
 * The depth of the instance `object` draws a surface of. A draw of no instance measures its own box.
 * @canonical The depth Godot sorts a draw's instance by
 * @perFrame
 */
export function drawSortDepth(
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  view: SortView
): number {
  const instance = repeatInstanceOf(object);
  const sorting = (measured.sorting = instance?.sorting?.() ?? DEFAULT_SORTING);
  // Only the one the depth reads: each costs a world transform.
  if (sorting.usesAabbCenter) fillWorldBox(measured.box, object, geometry);
  else measured.origin.setFromMatrixPosition(nodePose(object, instance));
  return instanceSortDepth(measured, view);
}

/**
 * The node's world transform, or the drawn object's where they are one.
 * @perFrame
 */
function nodePose(object: THREE.Object3D, instance: RepeatInstance | undefined): THREE.Matrix4 {
  return instance?.nodeMatrixWorld?.(nodeMatrix) ? nodeMatrix : object.matrixWorld;
}

/**
 * The instance's box, then the geometry's, then its origin. Godot treats an empty AABB as a point.
 * @perFrame
 */
function fillWorldBox(box: THREE.Box3, object: THREE.Object3D, geometry: THREE.BufferGeometry): void {
  if (instanceWorldBox(object, box)) return;
  writeGeometryBox(box, object, geometry);
}

/**
 * Writes the world box of `geometry` drawn at `object`, or its origin for an empty one.
 * @perFrame
 */
function writeGeometryBox(
  box: THREE.Box3,
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry
): THREE.Box3 {
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const ownBox = geometry.boundingBox!;
  // aabb.h:45-46
  if (!ownBox.isEmpty()) return transformBox(box.copy(ownBox), object.matrixWorld);
  box.min.copy(box.max.setFromMatrixPosition(object.matrixWorld));
  return box;
}
