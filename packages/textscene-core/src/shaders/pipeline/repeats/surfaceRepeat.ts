import * as THREE from 'three';
import {
  depthLayer,
  type RepeatedSurface,
  type SurfaceKey,
} from '../../../godot/rendering/surfaceRepeats.js';
import { transformBox } from '../transformBox.js';
import { isMirrored } from '../mirrored.js';
import {
  repeatInstanceOf,
  repeatMaterialOf,
  type RepeatFlags,
  type RepeatMaterial,
  type RepeatPass,
} from './repeatSources.js';

/** `RepeatFlags` bits, in `sort_key1` order (`render_forward_clustered.h:507-510`). */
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
  material: RepeatMaterial | null = null;
}

/** What one fill reads of the render: its scene, camera, pass and drawing width. */
export interface RepeatView {
  scene: THREE.Scene;
  camera: THREE.Camera;
  pass: RepeatPass;
  width: number;
}

/** Scratch for one fill: three fills one list at a time. */
const center = new THREE.Vector3();
const cameraPosition = new THREE.Vector3();
const forward = new THREE.Vector3();
const box = new THREE.Box3();

/**
 * False for a draw whose material never repeats. `flags`, read once, serve several shadow views.
 * @perFrame
 */
export function fillSurfaceRepeat(
  repeat: SurfaceRepeat,
  draw: SurfaceDraw,
  geometry: THREE.BufferGeometry,
  view: RepeatView,
  flags?: RepeatFlags
): boolean {
  const material = repeatMaterialOf(draw.material);
  if (!material) return false;
  const { object, group } = draw;
  const instance = repeatInstanceOf(object);
  const isOrthographic = (view.camera as THREE.OrthographicCamera).isOrthographicCamera === true;
  const { key } = repeat;
  repeat.material = material;
  fillFlags(key, flags ?? material.flagsOf(object, view.scene));
  repeat.canRepeat = instance !== undefined && hasNoOwnBuffers(object, geometry);
  repeat.isDrawn = instance?.isDrawn(view.pass, isOrthographic) ?? true;
  repeat.isMirrored = isMirrored(object);
  key.geometryId = geometry.id;
  key.surfaceIndex = group ? geometry.groups.indexOf(group) : 0;
  key.depthLayer = depthLayer(
    instanceDepth(object, geometry, view.camera, isOrthographic),
    zMaxOf(view.camera)
  );
  key.lodIndex = instance?.lodIndex(view.pass, geometry, group, view.width) ?? 0;
  return true;
}

/** @perFrame */
function fillFlags(key: SurfaceKey, flags: RepeatFlags): void {
  key.usesSoftShadow = (flags & REPEAT_SOFT_SHADOW) !== 0;
  key.usesProjector = (flags & REPEAT_PROJECTOR) !== 0;
  key.usesLightmap = (flags & REPEAT_LIGHTMAP) !== 0;
}

/**
 * Whether `object` draws `geometry` from shared buffers alone, as a mesh without `mesh_instance` (`:866`).
 * @perFrame
 */
function hasNoOwnBuffers(object: THREE.Object3D, geometry: THREE.BufferGeometry): boolean {
  const { isSkinnedMesh, isInstancedMesh, isBatchedMesh } = object as Partial<
    THREE.SkinnedMesh & THREE.InstancedMesh & THREE.BatchedMesh
  >;
  if (isSkinnedMesh || isInstancedMesh || isBatchedMesh) return false;
  const { morphAttributes } = geometry;
  if (morphAttributes.position !== undefined || morphAttributes.normal !== undefined) return false;
  return (geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry !== true;
}

/** `z_far - z_near` (`render_forward_clustered.cpp:926`). */
function zMaxOf(camera: THREE.Camera): number {
  const { near, far } = camera as THREE.PerspectiveCamera;
  return Math.fround(far - near);
}

/**
 * An orthogonal camera measures from its near plane (render_forward_clustered.cpp:944-956).
 * @perFrame
 */
function instanceDepth(
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  camera: THREE.Camera,
  isOrthographic: boolean
): number {
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  cameraPosition.setFromMatrixPosition(camera.matrixWorld);
  if (!isOrthographic) {
    geometry.boundingBox!.getCenter(center).applyMatrix4(object.matrixWorld);
    return center.distanceTo(cameraPosition);
  }
  transformBox(box.copy(geometry.boundingBox!), object.matrixWorld);
  camera.getWorldDirection(forward);
  center.set(
    forward.x < 0 ? box.max.x : box.min.x,
    forward.y < 0 ? box.max.y : box.min.y,
    forward.z < 0 ? box.max.z : box.min.z
  );
  const { near } = camera as THREE.OrthographicCamera;
  return forward.dot(center) - forward.dot(cameraPosition) - near;
}
