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
import { truncate } from '@textscene/utils/truncate';

/** The volumetric fog of one view, and the distance from its camera to its near plane's corner. */
export interface FogVolumeView extends FogVolumeFrame {
  nearCornerDistance: number;
}

/** One volume's dispatch, and the fog shader it runs with the values its parameters took. */
export interface FogVolumeDraw {
  fog: TranspiledFog;
  values: object | null;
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
const froxels: ReturnType<typeof fogVolumeFroxel>[] = [];
const viewCorner = new THREE.Vector3();

/** The draws of every visible volume with a fog shader, rewritten in place by each `pack`. */
export class FogVolumeDraws extends RowBuffer {
  readonly draws: FogVolumeDraw[] = [];
  /** A draw for each slot a pack has filled, which later packs overwrite in place. */
  private readonly slots: FogVolumeDraw[] = [];
  /** Whether a draw's shader reads `TIME`, which redraws the fog each frame. */
  usesTime = false;

  constructor() {
    super(ROW_LENGTH);
  }

  /** Finds the draws of `volumes` as `camera` sees them in `view`, and answers whether any changed. */
  pack(volumes: readonly FogVolumeObject[], camera: THREE.Camera, view: FogVolumeView): boolean {
    cameraFrustum(camera, frustum);
    this.begin();
    let hasFogChanged = false;
    let count = 0;
    this.usesTime = false;
    for (const volume of volumes) {
      if (!volume.fog || !visibleInTree(volume)) continue;
      const draw = this.slotAt(count, volume.fog);
      if (!writeDispatch(volume, camera, view, draw.dispatch)) continue;
      if (this.draws[count] !== draw || draw.fog !== volume.fog || draw.values !== volume.fogValues)
        hasFogChanged = true;
      draw.fog = volume.fog;
      draw.values = volume.fogValues;
      this.draws[count++] = draw;
      this.usesTime ||= volume.fog.usesTime;
      this.append(rowOf(draw.dispatch));
    }
    truncate(this.draws, count);
    return this.finish() || hasFogChanged;
  }

  private slotAt(index: number, fog: TranspiledFog): FogVolumeDraw {
    this.slots[index] ??= { fog, values: null, dispatch: emptyDispatch() };
    return this.slots[index];
  }
}

function emptyDispatch(): FogVolumeDispatch {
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
 * Writes `volume`'s dispatch into `dispatch`, or answers false for one the fog skips: culled, or empty.
 * @perFrame
 */
function writeDispatch(
  volume: FogVolumeObject,
  camera: THREE.Camera,
  view: FogVolumeView,
  dispatch: FogVolumeDispatch
): boolean {
  const isWorld = volume.shape === FogVolumeShape.WORLD;
  // Only a WORLD volume ignores culling (`scene/3d/fog_volume.cpp:90`).
  if (!isWorld && !frustum.intersectsBox(worldBounds(volume))) return false;
  const range = isWorld ? wholeGrid(view) : coveredFroxels(volume, camera, view);
  const { kernel, push } = dispatch;
  kernel.set(range.max.x - range.min.x, range.max.y - range.min.y, range.max.z - range.min.z);
  if (kernel.x <= 0 || kernel.y <= 0 || kernel.z <= 0) return false;
  const { width, height, depth } = view.grid;
  // A WORLD volume's size is twice the grid's (`environment/fog.cpp:723`).
  if (isWorld) push.size.set(width * 2, height * 2, depth * 2);
  else push.size.copy(volume.size);
  push.position.setFromMatrixPosition(volume.matrixWorld);
  push.corner.set(range.min.x, range.min.y, range.min.z);
  push.shape = volume.shape;
  push.transform.copy(volume.matrixWorld).invert();
  return true;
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

/** @perFrame */
function worldCornersOf(volume: FogVolumeObject): THREE.Vector3[] {
  for (let index = 0; index < UNIT_CORNERS.length; index++)
    worldCorners[index]!.copy(UNIT_CORNERS[index]!).multiply(volume.size).applyMatrix4(volume.matrixWorld);
  return worldCorners;
}

/** @perFrame */
function coveredFroxels(volume: FogVolumeObject, camera: THREE.Camera, view: FogVolumeView): FroxelRange {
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

function wholeGrid({ grid }: FogVolumeView): FroxelRange {
  return { min: { x: 0, y: 0, z: 0 }, max: { x: grid.width, y: grid.height, z: grid.depth } };
}
