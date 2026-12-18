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
  type RepeatInstance,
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
  instance: RepeatInstance | undefined = undefined;
  /** The surface's box in world space, which Godot's depth reads (render_forward_clustered.cpp:944-956). */
  readonly box = new THREE.Box3();
}

/** What a fill reads of the render: its scene, pass and drawing width, and the camera's place. */
export class RepeatView {
  scene: THREE.Scene | null = null;
  width = 0;
  isOrthographic = false;
  /** `z_far - z_near` (`render_forward_clustered.cpp:926`). */
  zMax = 0;
  /** An orthogonal camera measures from its near plane, along the way it looks. */
  near = 0;
  readonly position = new THREE.Vector3();
  readonly forward = new THREE.Vector3();

  constructor(readonly pass: RepeatPass) {}

  /** @perFrame */
  lookThrough(camera: THREE.Camera): void {
    const { near, far } = camera as THREE.PerspectiveCamera;
    this.isOrthographic = (camera as THREE.OrthographicCamera).isOrthographicCamera === true;
    this.zMax = Math.fround(far - near);
    this.near = near;
    this.position.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(this.forward);
  }
}

const center = new THREE.Vector3();

/**
 * False for a draw whose material never repeats.
 * @perFrame
 */
export function fillSurfaceRepeat(
  repeat: SurfaceRepeat,
  draw: SurfaceDraw,
  geometry: THREE.BufferGeometry,
  view: RepeatView
): boolean {
  if (!fillSurfaceFields(repeat, draw, geometry, view.scene!)) return false;
  fillViewFields(repeat, draw.group, geometry, view);
  return true;
}

/**
 * The fields each view of a pass shares: nothing moves in a pass. False for a material that never repeats.
 * @perFrame
 */
export function fillSurfaceFields(
  repeat: SurfaceRepeat,
  draw: SurfaceDraw,
  geometry: THREE.BufferGeometry,
  scene: THREE.Scene
): boolean {
  const material = repeatMaterialOf(draw.material);
  if (!material) return false;
  const { object, group } = draw;
  const instance = repeatInstanceOf(object);
  const { key } = repeat;
  repeat.material = material;
  repeat.instance = instance;
  fillFlags(key, material.flagsOf(object, scene));
  repeat.canRepeat = instance !== undefined && hasNoOwnBuffers(object, geometry);
  repeat.isMirrored = isMirrored(object);
  key.geometryId = geometry.id;
  key.surfaceIndex = group ? geometry.groups.indexOf(group) : 0;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  transformBox(repeat.box.copy(geometry.boundingBox!), object.matrixWorld);
  return true;
}

/**
 * The fields each view reads afresh: its cull, depth layer and LOD.
 * @perFrame
 */
export function fillViewFields(
  repeat: SurfaceRepeat,
  group: THREE.GeometryGroup | null,
  geometry: THREE.BufferGeometry,
  view: RepeatView
): void {
  const { instance, key } = repeat;
  repeat.isDrawn = instance?.isDrawn(view.pass, view.isOrthographic) ?? true;
  key.depthLayer = depthLayer(instanceDepth(repeat.box, view), view.zMax);
  key.lodIndex = instance?.lodIndex(view.pass, geometry, group, view.width) ?? 0;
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
