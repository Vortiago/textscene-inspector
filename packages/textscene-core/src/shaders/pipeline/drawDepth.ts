import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { instanceSortDepth, type InstanceSorting, type SortView } from '../../godot/rendering/sortDepth.js';
import { DEFAULT_SORTING } from '../../godot/scene/geometryInstance.js';
import { writePosedBox } from '../spatial/posedBox.js';
import { instanceWorldBox, repeatInstanceOf, type RepeatInstance } from './repeats/repeatSources.js';
import { transformBox } from './transformBox.js';

/** The draws of one render's lists that `measurePosedInstances` reads. */
export interface ListedDraws {
  readonly opaque: readonly { readonly object: THREE.Object3D }[];
  readonly transparent: readonly { readonly object: THREE.Object3D }[];
  readonly transmissive: readonly { readonly object: THREE.Object3D }[];
}

/** Bumped only by `measurePosedInstances`: a posed box of an earlier render is stale. */
let measuredRender = 0;

/** Written only by `notePosedDraws`: a skinned instance's posed box, stale once a later render measures. */
const posedBoxOf = perObject((_instance: RepeatInstance) => ({ box: new THREE.Box3(), render: -1 }));

/** Scratch, written only by `notePosedDraws`: the posed box of one skinned draw. */
const drawnPose = new THREE.Box3();

/** Scratch, written only by `drawSortDepth`: the instance it measures, overwritten by the next. */
const measured: { box: THREE.Box3; origin: THREE.Vector3; sorting: InstanceSorting } = {
  box: new THREE.Box3(),
  origin: new THREE.Vector3(),
  sorting: DEFAULT_SORTING,
};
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

// renderer_scene_cull.h:493-497, renderer_scene_cull.cpp:1991
/**
 * Measures each instance with a skinned draw in `lists` over all such draws, as a bone change re-measures it.
 * @perFrame
 */
export function measurePosedInstances(lists: ListedDraws): void {
  measuredRender++;
  notePosedDraws(lists.opaque);
  notePosedDraws(lists.transparent);
  notePosedDraws(lists.transmissive);
}

/** @perFrame */
function notePosedDraws(draws: readonly { readonly object: THREE.Object3D }[]): void {
  for (let index = 0; index < draws.length; index++) {
    const skinned = draws[index]!.object as THREE.SkinnedMesh;
    if (!skinned.isSkinnedMesh) continue;
    const instance = repeatInstanceOf(skinned);
    if (!instance || !writePosedBox(skinned, drawnPose)) continue;
    const posed = posedBoxOf(instance);
    if (posed.render !== measuredRender) posed.box.makeEmpty();
    posed.render = measuredRender;
    posed.box.union(drawnPose);
  }
}

/**
 * Writes the posed box of a skinned instance that this render measured. False for any other.
 * @perFrame
 */
function readPosedBox(instance: RepeatInstance, target: THREE.Box3): boolean {
  const posed = posedBoxOf(instance);
  if (posed.render !== measuredRender) return false;
  target.copy(posed.box);
  instance.boundPose?.(target);
  return true;
}

/**
 * The posed box, else the instance's box, else the geometry's, else the origin: a Godot AABB is never empty.
 * @perFrame
 */
function fillWorldBox(box: THREE.Box3, object: THREE.Object3D, geometry: THREE.BufferGeometry): void {
  const instance = repeatInstanceOf(object);
  if (instance && readPosedBox(instance, box)) return;
  if (instanceWorldBox(object, box)) return;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const ownBox = geometry.boundingBox!;
  // aabb.h:45-46
  if (ownBox.isEmpty()) box.min.copy(box.max.setFromMatrixPosition(object.matrixWorld));
  else transformBox(box.copy(ownBox), object.matrixWorld);
}
