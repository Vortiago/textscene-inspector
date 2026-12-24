import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { instanceSortDepth, type InstanceSorting, type SortView } from '../../godot/rendering/sortDepth.js';
import { DEFAULT_SORTING } from '../../godot/scene/geometryInstance.js';
import { writePosedBox } from '../spatial/posedBox.js';
import { instanceWorldBox, repeatInstanceOf, type RepeatInstance } from './repeats/repeatSources.js';
import { transformBox } from './transformBox.js';
import type { DrawScope } from './drawScope.js';
import { drawPlaceOf, standInHostOf } from './drawPlace.js';
import { StatePerRender } from './statePerRender.js';

/** The draws of one render's lists that `measurePosedInstances` reads. */
export interface ListedDraws {
  readonly opaque: readonly { readonly object: THREE.Object3D }[];
  readonly transparent: readonly { readonly object: THREE.Object3D }[];
  readonly transmissive: readonly { readonly object: THREE.Object3D }[];
}

/** One render's measure: its stamp, and each skinned instance's posed box, stale under an older stamp. */
interface PoseMeasure {
  render: number;
  readonly posedBoxOf: (instance: RepeatInstance) => { readonly box: THREE.Box3; render: number };
}

/** Bumped only by `measurePosedInstances`, so each render's measure has a stamp of its own. */
let lastMeasure = 0;

/** Its depth is written only by `POSE_SCOPE`, and back at zero between frames. */
const measures = new StatePerRender(emptyMeasure);

/** @notPerFrame a depth builds its measure once */
function emptyMeasure(): PoseMeasure {
  return { render: -1, posedBoxOf: perObject(() => ({ box: new THREE.Box3(), render: -1 })) };
}

/** A render inside a draw measures apart, so the draw's render keeps the posed boxes it measured. */
export const POSE_SCOPE: DrawScope = {
  leaveDraw: () => measures.enter(),
  returnToDraw: () => measures.leave(),
};

/** Scratch, written only by `unionDraws`: the box of one draw of an instance. */
const surfacePose = new THREE.Box3();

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

// renderer_scene_cull.h:493-497, renderer_scene_cull.cpp:1991, mesh_storage.cpp:722-806
/**
 * Measures each skinned instance with a draw in `lists` over all its surfaces, under its pose.
 * @perFrame
 */
export function measurePosedInstances(lists: ListedDraws): void {
  const measure = measures.now();
  measure.render = ++lastMeasure;
  notePosedDraws(lists.opaque, measure);
  notePosedDraws(lists.transparent, measure);
  notePosedDraws(lists.transmissive, measure);
}

/** @perFrame */
function notePosedDraws(draws: readonly { readonly object: THREE.Object3D }[], measure: PoseMeasure): void {
  for (let index = 0; index < draws.length; index++) {
    const { object } = draws[index]!;
    const instance = repeatInstanceOf(object);
    if (!instance || instance.isShared || instance.worldBoxIncludesPose) continue;
    // three culls each surface alone, so a listed one need not be the one that skins.
    const surfaces = instance.drawnSurfaces?.();
    const surface = baseSurfaceOf(object);
    if (!surfaces && !isSkinned(surface)) continue;
    const posed = measure.posedBoxOf(instance);
    if (posed.render === measure.render) continue;
    posed.render = measure.render;
    posed.box.makeEmpty();
    if (surfaces) unionSurfaces(surfaces, posed.box);
    else unionDraws(surface, posed.box);
  }
}

/**
 * Unions the draws of each of `surfaces`, or nothing where none is skinned.
 * @perFrame
 */
function unionSurfaces(surfaces: readonly THREE.Object3D[], target: THREE.Box3): void {
  if (!surfaces.some(isSkinned)) return;
  for (let index = 0; index < surfaces.length; index++) unionDraws(surfaces[index]!, target);
}

/** @perFrame */
function isSkinned(object: THREE.Object3D): object is THREE.SkinnedMesh {
  return (object as THREE.SkinnedMesh).isSkinnedMesh === true;
}

/**
 * The surface a `next_pass` link or an overlay draws over, a parent with the same hooks; else `drawn`.
 * @perFrame
 */
function baseSurfaceOf(drawn: THREE.Object3D): THREE.Object3D {
  let surface = drawn;
  while (surface.parent && surface.parent.onBeforeRender === drawn.onBeforeRender) surface = surface.parent;
  return surface;
}

// mesh_storage.cpp:722-806
/**
 * Unions `draw` and each surface below it with its hooks: one three does not skin adds its rest box.
 * @perFrame
 */
function unionDraws(draw: THREE.Object3D, target: THREE.Box3): void {
  // A surface's points and its passes draw its own geometry again, at the pose it already gave.
  if (standInHostOf(draw) || drawPlaceOf(draw).pass > 0) return;
  const { geometry } = draw as Partial<THREE.Mesh>;
  if (writeOwnPose(draw, surfacePose)) target.union(surfacePose);
  else if (geometry) target.union(writeGeometryBox(surfacePose, draw, geometry));
  const below = draw.children;
  for (let index = 0; index < below.length; index++) {
    if (below[index]!.onBeforeRender === draw.onBeforeRender) unionDraws(below[index]!, target);
  }
}

/**
 * Writes the posed box of `drawn` alone. False for a draw that is not skinned.
 * @perFrame
 */
function writeOwnPose(drawn: THREE.Object3D, target: THREE.Box3): boolean {
  return isSkinned(drawn) && writePosedBox(drawn, target);
}

/**
 * Writes the posed box of `drawn`'s instance, or of `drawn` alone while unmeasured. False for no skin.
 * @perFrame
 */
export function writeInstancePose(drawn: THREE.Object3D, target: THREE.Box3): boolean {
  const instance = repeatInstanceOf(drawn);
  if (instance && readPose(instance, drawn, target)) return true;
  if (!writeOwnPose(drawn, target)) return false;
  instance?.boundPose?.(target);
  return true;
}

/**
 * Writes the posed box of `drawn`'s instance, or of `drawn` alone under shared hooks. False for no pose.
 * @perFrame
 */
function readPose(instance: RepeatInstance, drawn: THREE.Object3D, target: THREE.Box3): boolean {
  if (instance.worldBoxIncludesPose) {
    instance.worldBox(target);
    return !target.isEmpty();
  }
  if (!(instance.isShared ? writeOwnPose(drawn, target) : readMeasuredPose(instance, target))) return false;
  instance.boundPose?.(target);
  return true;
}

/**
 * Writes the posed box this render measured for `instance`. False for an instance it did not measure.
 * @perFrame
 */
function readMeasuredPose(instance: RepeatInstance, target: THREE.Box3): boolean {
  const measure = measures.now();
  const posed = measure.posedBoxOf(instance);
  if (posed.render !== measure.render || posed.box.isEmpty()) return false;
  target.copy(posed.box);
  return true;
}

/**
 * The posed box, else the instance's box, else the geometry's, else the origin: a Godot AABB is never empty.
 * @perFrame
 */
function fillWorldBox(box: THREE.Box3, object: THREE.Object3D, geometry: THREE.BufferGeometry): void {
  const instance = repeatInstanceOf(object);
  if (instance && readPose(instance, object, box)) return;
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
