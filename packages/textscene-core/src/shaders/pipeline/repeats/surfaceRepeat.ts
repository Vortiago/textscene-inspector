import * as THREE from 'three';
import {
  depthLayer,
  type RepeatedSurface,
  type SurfaceKey,
} from '../../../godot/rendering/surfaceRepeats.js';
import {
  isOrthogonalProjection,
  projectionZFar,
  projectionZNear,
} from '../../../godot/rendering/cameraProjection.js';
import { surfaceIndexOf } from '../surfaceIndex.js';
import { transformBox } from '../transformBox.js';
import { isMirrored } from '../mirrored.js';
import { isDrawnAsRun } from './repeatedDraw.js';
import {
  repeatInstanceOf,
  type RepeatFlags,
  type RepeatInstance,
  type RepeatMaterial,
} from './repeatSources.js';

/** `RepeatFlags` bits, in `sort_key1` order (`render_forward_clustered.h:506-509`). */
export const REPEAT_SOFT_SHADOW = 1;
export const REPEAT_PROJECTOR = 2;
export const REPEAT_LIGHTMAP = 4;

/** A surface draw as three lists it: an item of a render list, or a prepass surface. */
export interface SurfaceDraw {
  readonly object: THREE.Object3D;
  readonly material: THREE.Material;
  readonly group: THREE.GeometryGroup | null;
}

/** One draw's repeat fields, filled before its list sorts. */
export class SurfaceRepeat implements RepeatedSurface {
  readonly key: SurfaceKey = {
    geometryId: 0,
    surfaceIndex: 0,
    depthLayer: 0,
    usesLightmap: false,
    usesProjector: false,
    usesSoftShadow: false,
    lodIndex: 0,
  };
  canRepeat = false;
  isMirrored = false;
  isDrawn = true;
  /** The instances one draw of the material reads. A number, as a pooled record outlives its material. */
  capacity = 1;
  /** The surface's box in world space, which Godot's depth reads (render_forward_clustered.cpp:944-956). */
  readonly box = new THREE.Box3();
}

/** Scratch, written only by `standardProjection`. */
const unreversed = new THREE.Matrix4();

/**
 * Godot's plane formulas read a depth of -1 to 1, and a reversed camera's runs from 1 at near to 0 at far.
 * @perFrame
 */
function standardProjection(camera: THREE.Camera): THREE.Matrix4 {
  if (!camera.reversedDepth) return camera.projectionMatrix;
  const { elements } = unreversed.copy(camera.projectionMatrix);
  for (let column = 0; column < 16; column += 4) {
    elements[column + 2] = elements[column + 3]! - 2 * elements[column + 2]!;
  }
  return unreversed;
}

/** What a fill reads of the render: its scene and drawing width, and the camera's place. */
export class RepeatView {
  scene: THREE.Scene | null = null;
  width = 0;
  isOrthographic = false;
  /** `z_far - z_near` of the projection (`render_forward_clustered.cpp:926`). */
  zMax = 0;
  /** An orthogonal camera measures from its near plane, along the way it looks. */
  near = 0;
  readonly position = new THREE.Vector3();
  readonly forward = new THREE.Vector3();

  /** @perFrame */
  lookThrough(camera: THREE.Camera): void {
    const projection = standardProjection(camera).elements;
    const near = projectionZNear(projection);
    this.isOrthographic = isOrthogonalProjection(projection);
    this.zMax = Math.fround(projectionZFar(projection) - near);
    this.near = near;
    this.position.setFromMatrixPosition(camera.matrixWorld);
    // Not `getWorldDirection`, which recomposes the camera's world matrix in the middle of a render.
    this.forward.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();
  }
}

/** A draw of every group at once, which never repeats with a draw of one of them. */
const WHOLE_GEOMETRY = -1;

/** Scratch, written only by `instanceDepth`: the point it measures, overwritten by the next. */
const center = new THREE.Vector3();

/**
 * Fills a draw's repeat fields by the rule of its material.
 * @perFrame
 */
export function fillSurfaceRepeat(
  repeat: SurfaceRepeat,
  rule: RepeatMaterial,
  draw: SurfaceDraw,
  geometry: THREE.BufferGeometry,
  view: RepeatView
): void {
  const { object, group } = draw;
  const instance = repeatInstanceOf(object);
  const { key } = repeat;
  repeat.capacity = rule.capacity;
  fillFlags(key, rule.flagsOf(object, view.scene!));
  repeat.canRepeat = instance !== undefined && hasNoOwnBuffers(object, geometry);
  repeat.isMirrored = isMirrored(object);
  key.geometryId = geometry.id;
  key.surfaceIndex = group ? surfaceIndexOf(geometry.groups, group) : WHOLE_GEOMETRY;
  fillWorldBox(repeat.box, instance, object, geometry);
  repeat.isDrawn = instance?.isDrawn() ?? true;
  key.depthLayer = depthLayer(instanceDepth(repeat.box, view), view.zMax);
  key.lodIndex = instance?.lodIndex(geometry, group, view.width) ?? 0;
}

/**
 * The instance's box, as Godot's depth reads it, or the geometry's box where the instance has none.
 * @perFrame
 */
function fillWorldBox(
  box: THREE.Box3,
  instance: RepeatInstance | undefined,
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry
): void {
  instance?.worldBox(box);
  if (instance && !box.isEmpty()) return;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  transformBox(box.copy(geometry.boundingBox!), object.matrixWorld);
}

/** @perFrame */
function fillFlags(key: SurfaceKey, flags: RepeatFlags): void {
  key.usesSoftShadow = (flags & REPEAT_SOFT_SHADOW) !== 0;
  key.usesProjector = (flags & REPEAT_PROJECTOR) !== 0;
  key.usesLightmap = (flags & REPEAT_LIGHTMAP) !== 0;
}

/**
 * Whether `object` draws `geometry` from shared buffers alone (render_forward_clustered.cpp:866).
 * @perFrame
 */
function hasNoOwnBuffers(object: THREE.Object3D, geometry: THREE.BufferGeometry): boolean {
  const { isSkinnedMesh, isInstancedMesh, isBatchedMesh } = object as Partial<
    THREE.SkinnedMesh & THREE.InstancedMesh & THREE.BatchedMesh
  >;
  if (isSkinnedMesh || isInstancedMesh || isBatchedMesh) return false;
  const { morphAttributes } = geometry;
  if (morphAttributes.position !== undefined || morphAttributes.normal !== undefined) return false;
  return (
    (geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry !== true || isDrawnAsRun(geometry)
  );
}

/**
 * An orthogonal view measures from its near plane to the nearest corner (render_forward_clustered.cpp:944).
 * @perFrame
 */
function instanceDepth(box: THREE.Box3, view: RepeatView): number {
  if (!view.isOrthographic) return box.getCenter(center).distanceTo(view.position);
  const { forward } = view;
  center.set(
    forward.x < 0 ? box.max.x : box.min.x,
    forward.y < 0 ? box.max.y : box.min.y,
    forward.z < 0 ? box.max.z : box.min.z
  );
  return forward.dot(center) - forward.dot(view.position) - view.near;
}
