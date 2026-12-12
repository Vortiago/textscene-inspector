import * as THREE from 'three';
import {
  ClusterElement,
  CLUSTER_SIZE_SHIFT,
  CLUSTER_Z_SLICES,
} from '../../../godot/rendering/clusterElement.js';
import { SphereColumns } from './sphereCoverage.js';
import { tileCoverage, type ClusterShape } from './tileColumns.js';
import { MAX_CLUSTERED_ELEMENTS_DEFAULT } from '../../../godot/rendering/forwardLimits.js';
import { uprightCamera } from '../../pipeline/godotRows.js';

const ELEMENT_TYPES = Object.keys(ClusterElement).length;

const CLUSTER_SIZE = 1 << CLUSTER_SIZE_SHIFT;

// buildCluster replaces the last view's columns when the projection or tile layout changes.
const columns = new SphereColumns();

/** `add_box`'s transform and half size (`cluster_builder_rd.h:346`), or the box around a light's volume. */
export interface ClusterBox {
  readonly type: (typeof ClusterElement)[keyof typeof ClusterElement];
  /** Box space to world space. */
  readonly transform: THREE.Matrix4;
  readonly halfSize: THREE.Vector3;
  /** A box when absent. */
  readonly shape?: ClusterShape;
}

/** The view a cluster is built for: its camera and its size in pixels. */
export interface ClusterView {
  readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly width: number;
  readonly height: number;
}

/** `cluster_buffer` and the members that read it (`render_forward_clustered.cpp:711-717`). */
export interface Cluster {
  readonly words: Uint32Array;
  /** `cluster_shift`. */
  readonly shift: number;
  /** `cluster_width`, in tiles. */
  readonly width: number;
  readonly height: number;
  /** `cluster_type_size`, in words. */
  readonly typeSize: number;
  /** `max_cluster_element_count_div_32`. */
  readonly maxElementsDiv32: number;
}

/** A box's extent on the screen in pixels from the top left, and in view depth. */
interface BoxExtent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  fromSlice: number;
  toSlice: number;
}

/** WebGL 2 has no `atomicOr` (`cluster_render.glsl`), so this marks a superset of Godot's tiles. */
export function buildCluster(
  { camera, width: pixelsAcross, height: pixelsDown }: ClusterView,
  boxes: readonly ClusterBox[],
  maxElements = MAX_CLUSTERED_ELEMENTS_DEFAULT,
  reuse?: Uint32Array
): Cluster {
  // Tiles count rows from the top, as Godot's `gl_FragCoord` does in any render.
  const view = { camera: uprightCamera(camera), width: pixelsAcross, height: pixelsDown };
  const width = tilesAcross(view.width);
  const height = tilesAcross(view.height);
  const maxElementsDiv32 = maxElements / 32;
  const tileWords = maxElementsDiv32 + CLUSTER_Z_SLICES;
  const wordCount = width * height * ELEMENT_TYPES * tileWords;
  const cluster: Cluster = {
    words: reuse?.length === wordCount ? reuse.fill(0) : new Uint32Array(wordCount),
    shift: CLUSTER_SIZE_SHIFT,
    width,
    height,
    typeSize: width * height * tileWords,
    maxElementsDiv32,
  };
  const countByType = new Array<number>(ELEMENT_TYPES).fill(0);
  const toView = new THREE.Matrix4();
  const tiled = {
    camera: view.camera,
    width: view.width,
    height: view.height,
    size: CLUSTER_SIZE,
    tiles: width,
    rows: height,
  };
  let held: Float64Array | undefined;
  const sphereColumnsOnce = () => (held ??= columns.forView(tiled));
  for (const box of boxes) {
    const index = countByType[box.type]!;
    if (index === maxElements) continue;
    countByType[box.type] = index + 1;
    toView.multiplyMatrices(view.camera.matrixWorldInverse, box.transform);
    const extent = boxExtent(view, toView, box.halfSize);
    if (!extent) continue;
    const covers = tileCoverage(box.shape ?? 'box', toView, box.halfSize, tiled, sphereColumnsOnce);
    mark(cluster, box.type, index, extent, covers);
  }
  return cluster;
}

/** `division_round_up(pixels, cluster_size)` (`cluster_builder_rd.cpp:338-339`). */
export function tilesAcross(pixels: number): number {
  return Math.floor((pixels - 1) / CLUSTER_SIZE) + 1;
}

/** `adjust_perspective_znear(0.0001)` (`cluster_builder_rd.cpp:470`). */
function rasterNear(camera: ClusterView['camera']): number {
  return (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 0.0001 : camera.near;
}

const CORNER_SIGNS = [-1, 1];

/** Scratch for one box's corners in view space, overwritten by the next box. */
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const projected = new THREE.Vector3();
const crossing = new THREE.Vector3();

/** The box's screen rectangle past the raster's near plane, and its slices, or nothing off the screen. */
function boxExtent(view: ClusterView, toView: THREE.Matrix4, half: THREE.Vector3): BoxExtent | null {
  let corner = 0;
  for (const x of CORNER_SIGNS)
    for (const y of CORNER_SIGNS)
      for (const z of CORNER_SIGNS)
        corners[corner++]!.set(x * half.x, y * half.y, z * half.z).applyMatrix4(toView);
  const { camera } = view;
  const near = rasterNear(camera);
  const extent: BoxExtent = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    fromSlice: 0,
    toSlice: 0,
  };
  const include = (point: THREE.Vector3) => {
    projected.copy(point).applyMatrix4(camera.projectionMatrix);
    const x = (projected.x * 0.5 + 0.5) * view.width;
    const y = (0.5 - projected.y * 0.5) * view.height;
    extent.minX = Math.min(extent.minX, x);
    extent.maxX = Math.max(extent.maxX, x);
    extent.minY = Math.min(extent.minY, y);
    extent.maxY = Math.max(extent.maxY, y);
  };
  let nearest = Infinity;
  let farthest = -Infinity;
  for (const point of corners) {
    const depth = -point.z;
    nearest = Math.min(nearest, depth);
    farthest = Math.max(farthest, depth);
    if (depth >= near) include(point);
  }
  for (const [from, to] of BOX_EDGES) {
    const a = corners[from]!;
    const b = corners[to]!;
    if (-a.z < near === -b.z < near) continue;
    include(crossing.lerpVectors(a, b, (-near - a.z) / (b.z - a.z)));
  }
  if (extent.maxX < 0 || extent.minX >= view.width || extent.maxY < 0 || extent.minY >= view.height)
    return null;
  extent.fromSlice = touchesNear(camera, toView, half, nearest) ? 0 : sliceOf(nearest, camera.far);
  extent.toSlice = farthest > camera.far ? CLUSTER_Z_SLICES : sliceOf(farthest, camera.far) + 1;
  return extent;
}

/** Each edge of the box as two corner indices: corners differ in one sign bit. */
const BOX_EDGES: readonly (readonly [number, number])[] = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((corner) =>
  [1, 2, 4].filter((bit) => !(corner & bit)).map((bit) => [corner, corner | bit] as const)
);

const inverse = new THREE.Matrix4();
const origin = new THREE.Vector3();

/** `touches_near` (`cluster_builder_rd.h:366-373`): the camera inside the box, or past its near side. */
function touchesNear(
  camera: ClusterView['camera'],
  toView: THREE.Matrix4,
  half: THREE.Vector3,
  nearest: number
): boolean {
  if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return nearest < camera.near;
  origin.set(0, 0, 0).applyMatrix4(inverse.copy(toView).invert());
  return Math.abs(origin.x) < half.x && Math.abs(origin.y) < half.y && Math.abs(origin.z) < half.z;
}

/** `z_bit` of a view depth (`cluster_render.glsl:144-146`). */
function sliceOf(depth: number, far: number): number {
  return Math.min(Math.max(Math.floor((depth / far) * CLUSTER_Z_SLICES), 0), CLUSTER_Z_SLICES - 1);
}

/** Division, not `>> CLUSTER_SIZE_SHIFT`: an edge near the camera plane projects past 32 bits. */
function tileOf(pixel: number, tiles: number): number {
  return Math.min(Math.max(Math.floor(pixel / CLUSTER_SIZE), 0), tiles - 1);
}

/** `cluster_store.glsl:73-111`, in each tile of `extent` that `covers` the element. */
function mark(
  cluster: Cluster,
  type: number,
  index: number,
  extent: BoxExtent,
  covers: (x: number, y: number) => boolean
): void {
  const { words, width, height, maxElementsDiv32 } = cluster;
  const tileWords = maxElementsDiv32 + CLUSTER_Z_SLICES;
  const fromX = tileOf(extent.minX, width);
  const toX = tileOf(extent.maxX, width);
  const fromY = tileOf(extent.minY, height);
  const toY = tileOf(extent.maxY, height);
  const bit = (1 << (index & 31)) >>> 0;
  for (let y = fromY; y <= toY; y++)
    for (let x = fromX; x <= toX; x++) {
      if (!covers(x, y)) continue;
      const tile = (x + width * y + type * width * height) * tileWords;
      const bitsAt = tile + (index >> 5);
      words[bitsAt] = words[bitsAt]! | bit;
      for (let slice = extent.fromSlice; slice < extent.toSlice; slice++) {
        const at = tile + maxElementsDiv32 + slice;
        // Each type visits its indices in ascending order, even when the tile skips some.
        const previous = words[at]!;
        words[at] = (previous ? previous & 0xffff : index) | ((index + 1) << 16);
      }
    }
}
