import * as THREE from 'three';
import {
  volumetricFogFrustum,
  type FogProjection,
  type VolumetricFogGrid,
} from '../../../godot/rendering/environment/volumetricFog.js';
import { cameraFrustum } from '../../pipeline/cameraFrustum.js';
import type { FogVolumeView } from './fogVolumeDispatch.js';

/** Scratch for the frustum's sections, overwritten by each projection. */
const near = new THREE.Vector3();
const far = new THREE.Vector3();

/** The view-space corner of the frustum at the clip-space depth `ndcZ`. */
function sectionAt(camera: THREE.Camera, ndcZ: number, section: THREE.Vector3): THREE.Vector3 {
  return section.set(1, 1, ndcZ).applyMatrix4(camera.projectionMatrixInverse);
}

/**
 * The camera's projection as the fog reads it: its near and far sections in view space.
 * @perFrame
 */
export function fogProjection(camera: THREE.Camera): FogProjection {
  sectionAt(camera, -1, near);
  sectionAt(camera, 1, far);
  return {
    near: -near.z,
    far: -far.z,
    nearHalfExtents: { x: Math.abs(near.x), y: Math.abs(near.y) },
    farHalfExtents: { x: Math.abs(far.x), y: Math.abs(far.y) },
    isOrthographic: (camera as THREE.OrthographicCamera).isOrthographicCamera === true,
  };
}

/** The fog an Environment gives a view: its length and its stored detail spread. */
export interface FogReach {
  readonly length: number;
  readonly detailSpread: number;
}

/** A view for `writeFogVolumeView` to fill. */
export function emptyFogVolumeView(): FogVolumeView {
  return {
    grid: { width: 0, height: 0, depth: 0 },
    begin: { x: 0, y: 0 },
    end: { x: 0, y: 0 },
    length: 0,
    detailSpread: 1,
    nearCornerDistance: 0,
    frustum: new THREE.Frustum(),
  };
}

/**
 * Writes the view `camera`'s FogVolumes find their froxels in, from its `fogProjection` (`fog.cpp:582-596`).
 * @perFrame
 */
export function writeFogVolumeView(
  view: FogVolumeView,
  camera: THREE.Camera,
  projection: FogProjection,
  { length, detailSpread }: FogReach,
  grid: VolumetricFogGrid
): FogVolumeView {
  const { x, y } = projection.nearHalfExtents;
  const { begin, end } = volumetricFogFrustum(projection, length);
  view.grid = grid;
  view.begin = begin;
  view.end = end;
  // eslint-disable-next-line frame/no-garbage -- the fog's length, not an array's
  view.length = length;
  view.detailSpread = detailSpread;
  view.nearCornerDistance = Math.hypot(x, y, projection.near);
  cameraFrustum(camera, view.frustum);
  return view;
}
