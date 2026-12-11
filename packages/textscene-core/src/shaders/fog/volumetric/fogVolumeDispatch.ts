import * as THREE from 'three';
import {
  FogVolumeShape,
  fogVolumeFroxel,
  fogVolumeFroxelRange,
  isCameraNearFogVolume,
  type FogVolumeFrame,
  type FroxelRange,
} from '../../../godot/rendering/environment/fogVolume.js';
import type { FogVolumeDispatch } from '../fogDensityMaps.js';

/** A FogVolume as its dispatch reads it: its shape, its size and its world transform. */
export interface PlacedFogVolume {
  readonly shape: number;
  readonly size: THREE.Vector3;
  readonly matrixWorld: THREE.Matrix4;
}

/** One view's volumetric fog, its camera's distance to the near plane's corner, and its frustum. */
export interface FogVolumeView extends FogVolumeFrame {
  nearCornerDistance: number;
  readonly frustum: THREE.Frustum;
}

/** The unit cube's corners, which the size scales into a volume's local corners. */
const UNIT_CORNERS = [-0.5, 0.5].flatMap((x) =>
  [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new THREE.Vector3(x, y, z)))
);

/** Scratch for one volume, overwritten by each. */
const cameraPosition = new THREE.Vector3();
const bounds = new THREE.Box3();
const worldCorners = UNIT_CORNERS.map(() => new THREE.Vector3());
const froxels: ReturnType<typeof fogVolumeFroxel>[] = [];
const viewCorner = new THREE.Vector3();
const wholeGridRange: FroxelRange = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

/** A dispatch for `writeFogVolumeDispatch` to fill. */
export function emptyFogVolumeDispatch(): FogVolumeDispatch {
  return {
    push: {
      position: new THREE.Vector3(),
      size: new THREE.Vector3(),
      corner: new THREE.Vector3(),
      shape: 0,
      transform: new THREE.Matrix4(),
    },
    kernel: new THREE.Vector3(),
  };
}

/**
 * Writes `volume`'s dispatch into `dispatch`, or answers false for a culled or empty one (`fog.cpp:660-786`).
 * @perFrame
 */
export function writeFogVolumeDispatch(
  volume: PlacedFogVolume,
  camera: THREE.Camera,
  view: FogVolumeView,
  dispatch: FogVolumeDispatch
): boolean {
  const isWorld = volume.shape === FogVolumeShape.WORLD;
  // Only a WORLD volume ignores culling (`scene/3d/fog_volume.cpp:90`).
  if (!isWorld && !view.frustum.intersectsBox(worldBounds(volume))) return false;
  const range = isWorld ? wholeGrid(view) : coveredFroxels(volume, camera, view);
  const { kernel, push } = dispatch;
  kernel.set(range.max.x - range.min.x, range.max.y - range.min.y, range.max.z - range.min.z);
  if (kernel.x <= 0 || kernel.y <= 0 || kernel.z <= 0) return false;
  const { width, height, depth } = view.grid;
  // A WORLD volume's size is twice the grid's (`fog.cpp:723`).
  if (isWorld) push.size.set(width * 2, height * 2, depth * 2);
  else push.size.copy(volume.size);
  push.position.setFromMatrixPosition(volume.matrixWorld);
  push.corner.set(range.min.x, range.min.y, range.min.z);
  push.shape = volume.shape;
  push.transform.copy(volume.matrixWorld).invert();
  return true;
}

/** The world box around the volume's corners, which Godot culls its instance by. */
function worldBounds(volume: PlacedFogVolume): THREE.Box3 {
  return bounds.setFromPoints(worldCornersOf(volume));
}

/** @perFrame */
function worldCornersOf(volume: PlacedFogVolume): THREE.Vector3[] {
  for (let index = 0; index < UNIT_CORNERS.length; index++)
    worldCorners[index]!.copy(UNIT_CORNERS[index]!).multiply(volume.size).applyMatrix4(volume.matrixWorld);
  return worldCorners;
}

/** @perFrame */
function coveredFroxels(volume: PlacedFogVolume, camera: THREE.Camera, view: FogVolumeView): FroxelRange {
  const corners = worldCornersOf(volume);
  for (let index = 0; index < corners.length; index++)
    froxels[index] = fogVolumeFroxel(
      viewCorner.copy(corners[index]!).applyMatrix4(camera.matrixWorldInverse),
      view
    );
  cameraPosition.setFromMatrixPosition(camera.matrixWorld);
  const isCameraInside = isCameraNearFogVolume(cameraPosition, corners, view.nearCornerDistance);
  return fogVolumeFroxelRange(froxels, { isCameraInside, grid: view.grid });
}

/** @perFrame */
function wholeGrid({ grid: { width, height, depth } }: FogVolumeView): FroxelRange {
  const { max } = wholeGridRange;
  max.x = width;
  max.y = height;
  max.z = depth;
  return wholeGridRange;
}
