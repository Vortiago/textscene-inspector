import * as THREE from 'three';
import {
  FogVolumeShape,
  fogVolumeFroxel,
  fogVolumeFroxelRange,
  isCameraNearFogVolume,
  type FogVolumeFrame,
  type FroxelRange,
} from '../../godot/rendering/environment/fogVolume.js';
import type { FogVolumeDispatch } from '../../shaders/fog/fogDensityMaps.js';
import type { TranspiledFog } from '../../shaders/fog/transpileFog.js';
import { visibleInTree } from '../visibleInTree.js';
import type { FogVolumeObject } from './fogVolumeObject.js';
import { RowBuffer } from '../rowTexture/packedRows.js';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum';

/** The volumetric fog of one view, and the distance from its camera to its near plane's corner. */
export interface FogVolumeView extends FogVolumeFrame {
  nearCornerDistance: number;
}

/** One volume's dispatch, and the fog shader it runs. */
export interface FogVolumeDraw {
  readonly fog: TranspiledFog;
  readonly dispatch: FogVolumeDispatch;
}

/** A dispatch's numbers, which a redraw compares: position, size, corner, shape, kernel and transform. */
const ROW_LENGTH = 3 + 3 + 3 + 1 + 3 + 16;

/** The unit cube's corners, which the size scales into a volume's local corners. */
const UNIT_CORNERS = [-0.5, 0.5].flatMap((x) =>
  [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new THREE.Vector3(x, y, z)))
);

/** Scratch for one volume, overwritten by each. */
const row = new Float32Array(ROW_LENGTH);
const cameraPosition = new THREE.Vector3();
const bounds = new THREE.Box3();
const frustum = new THREE.Frustum();
const worldCorners = UNIT_CORNERS.map(() => new THREE.Vector3());
const viewCorner = new THREE.Vector3();

/** The draws of every visible volume with a fog shader, rewritten in place by each `pack`. */
export class FogVolumeDraws extends RowBuffer {
  readonly draws: FogVolumeDraw[] = [];
  /** Whether a draw's shader reads `TIME`, which redraws the fog each frame. */
  usesTime = false;

  constructor() {
    super(ROW_LENGTH);
  }

  /** Finds the draws of `volumes` as `camera` sees them in `view`, and answers whether any changed. */
  pack(volumes: readonly FogVolumeObject[], camera: THREE.Camera, view: FogVolumeView): boolean {
    cameraFrustum(camera, frustum);
    this.begin();
    let hasShaderChanged = false;
    let count = 0;
    this.usesTime = false;
    for (const volume of volumes) {
      const dispatch = volume.fog && visibleInTree(volume) ? dispatchOf(volume, camera, view) : null;
      if (!dispatch) continue;
      const held = this.draws[count];
      if (held?.fog !== volume.fog) hasShaderChanged = true;
      this.draws[count++] = { fog: volume.fog!, dispatch };
      this.usesTime ||= volume.fog!.usesTime;
      this.append(rowOf(dispatch));
    }
    this.draws.length = count;
    return this.finish() || hasShaderChanged;
  }
}

/** `volume`'s dispatch, or null for one the fog skips: culled, or covering no froxel. */
function dispatchOf(
  volume: FogVolumeObject,
  camera: THREE.Camera,
  view: FogVolumeView
): FogVolumeDispatch | null {
  const isWorld = volume.shape === FogVolumeShape.WORLD;
  // Only a WORLD volume ignores culling (`scene/3d/fog_volume.cpp:90`).
  if (!isWorld && !frustum.intersectsBox(worldBounds(volume))) return null;
  const range = isWorld ? wholeGrid(view) : coveredFroxels(volume, camera, view);
  const kernel = new THREE.Vector3(
    range.max.x - range.min.x,
    range.max.y - range.min.y,
    range.max.z - range.min.z
  );
  if (kernel.x <= 0 || kernel.y <= 0 || kernel.z <= 0) return null;
  const { width, height, depth } = view.grid;
  // A WORLD volume's size is twice the grid's (`environment/fog.cpp:723`).
  const size = isWorld ? new THREE.Vector3(width * 2, height * 2, depth * 2) : volume.size.clone();
  return {
    push: {
      position: new THREE.Vector3().setFromMatrixPosition(volume.matrixWorld),
      size,
      corner: new THREE.Vector3(range.min.x, range.min.y, range.min.z),
      shape: volume.shape,
      transform: volume.matrixWorld.clone().invert(),
    },
    kernel,
  };
}

function rowOf({ push, kernel }: FogVolumeDispatch): Float32Array {
  push.position.toArray(row, 0);
  push.size.toArray(row, 3);
  push.corner.toArray(row, 6);
  row[9] = push.shape;
  kernel.toArray(row, 10);
  row.set(push.transform.elements, 13);
  return row;
}

/** The world box around the volume's corners, which Godot culls its instance by. */
function worldBounds(volume: FogVolumeObject): THREE.Box3 {
  return bounds.setFromPoints(worldCornersOf(volume));
}

function worldCornersOf(volume: FogVolumeObject): THREE.Vector3[] {
  UNIT_CORNERS.forEach((unit, i) =>
    worldCorners[i]!.copy(unit).multiply(volume.size).applyMatrix4(volume.matrixWorld)
  );
  return worldCorners;
}

function coveredFroxels(volume: FogVolumeObject, camera: THREE.Camera, view: FogVolumeView): FroxelRange {
  const corners = worldCornersOf(volume);
  const froxels = corners.map((corner) =>
    fogVolumeFroxel(viewCorner.copy(corner).applyMatrix4(camera.matrixWorldInverse), view)
  );
  cameraPosition.setFromMatrixPosition(camera.matrixWorld);
  const isCameraInside = isCameraNearFogVolume(cameraPosition, corners, view.nearCornerDistance);
  return fogVolumeFroxelRange(froxels, { isCameraInside, grid: view.grid });
}

function wholeGrid({ grid }: FogVolumeView): FroxelRange {
  return { min: { x: 0, y: 0, z: 0 }, max: { x: grid.width, y: grid.height, z: grid.depth } };
}
