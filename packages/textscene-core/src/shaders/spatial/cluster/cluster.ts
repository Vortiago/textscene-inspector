import * as THREE from 'three';
import {
  ClusterElement,
  CLUSTER_SIZE_SHIFT,
  CLUSTER_Z_SLICES,
} from '../../../godot/rendering/clusterElement.js';
import { MASK_BITS } from './maskLimits.js';
import { OutlineCoverage } from './outlineCoverage.js';
import { SphereColumns, SphereCoverage } from './sphereCoverage.js';
import type { ClusterShape } from './tileColumns.js';
import { MAX_CLUSTERED_ELEMENTS_DEFAULT } from '../../../godot/rendering/forwardLimits.js';
import { uprightCamera } from '../../pipeline/godotRows.js';

const ELEMENT_TYPES = Object.keys(ClusterElement).length;

const CLUSTER_SIZE = 1 << CLUSTER_SIZE_SHIFT;

// buildCluster replaces the last view's columns when the projection or tile layout changes.
const columns = new SphereColumns();
// Each tile test runs synchronously inside mark. A returned cluster owns none of this scratch.
const spheres = new SphereCoverage();
const outlines = new OutlineCoverage();
const countByType = new Array<number>(ELEMENT_TYPES);
const toView = new THREE.Matrix4();
const extent: BoxExtent = { minX: 0, maxX: 0, minY: 0, maxY: 0, fromSlice: 0, toSlice: 0 };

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
  /** Each depth slice holds its four clipped masks directly. */
  readonly packed: boolean;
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

/** The frame replaces its cluster on every view. Keep one buffer and two shorter views of it. */
export class ClusterWords {
  private full = new Uint32Array(0);
  private recent = this.full;
  private previous = this.full;
  private marked = 0;

  /**
   * Clear the full extent that could contain marks, including the tail a smaller view cannot see.
   * @perFrame
   */
  take(count: number, hasBoxes: boolean): Uint32Array {
    if (count > this.full.length) {
      this.full = new Uint32Array(count);
      this.recent = this.previous = this.full;
    } else if (this.marked) this.full.fill(0, 0, this.marked);
    this.marked = hasBoxes ? count : 0;
    if (count === this.full.length) return this.full;
    if (count === this.recent.length) return this.recent;
    const older = this.previous;
    this.previous = this.recent;
    this.recent = older.length === count ? older : this.full.subarray(0, count);
    return this.recent;
  }
}

/**
 * WebGL 2 has no `atomicOr` (`cluster_render.glsl`), so this marks a superset of Godot's tiles.
 * @perFrame
 */
export function buildCluster(
  view: ClusterView,
  boxes: readonly ClusterBox[],
  maxElements = MAX_CLUSTERED_ELEMENTS_DEFAULT,
  reuse?: Uint32Array | ClusterWords
): Cluster {
  // Tiles count rows from the top, as Godot's `gl_FragCoord` does in any render.
  const width = tilesAcross(view.width);
  const height = tilesAcross(view.height);
  const maxElementsDiv32 = maxElements / 32;
  const tileWords = maxElementsDiv32 + CLUSTER_Z_SLICES;
  const wordCount = width * height * ELEMENT_TYPES * tileWords;
  const cluster: Cluster = {
    packed: false,
    words:
      reuse instanceof ClusterWords
        ? reuse.take(wordCount, boxes.length > 0)
        : reuse?.length === wordCount
          ? reuse.fill(0)
          : new Uint32Array(wordCount),
    shift: CLUSTER_SIZE_SHIFT,
    width,
    height,
    typeSize: width * height * tileWords,
    maxElementsDiv32,
  };
  markBoxes(cluster, view, boxes, maxElements);
  return cluster;
}

/** One RGBA32UI texel holds the omni, spot, decal and probe masks of a tile and slice. */
const MASK_CHANNELS = 4;

/** Only the clipped masks go to the GPU. @perFrame */
export function buildClusterMasks(
  view: ClusterView,
  boxes: readonly ClusterBox[],
  storage = new ClusterWords(),
  tileMasks = new ClusterWords()
): Cluster {
  const width = tilesAcross(view.width);
  const height = tilesAcross(view.height);
  const count = width * height * MASK_CHANNELS;
  const cluster = {
    packed: true,
    words: storage.take(count * CLUSTER_Z_SLICES, boxes.length > 0),
    shift: CLUSTER_SIZE_SHIFT,
    width,
    height,
    typeSize: 0,
    maxElementsDiv32: 0,
  };
  const tiles = tileMasks.take(count, boxes.length > 0);
  return markBoxes(cluster, view, boxes, MASK_BITS, tiles)
    ? cluster
    : buildCluster(view, boxes, undefined, storage);
}

/** Returns false if the masks cannot hold every box. Full lists stop at the engine limit. @perFrame */
function markBoxes(
  cluster: Cluster,
  source: ClusterView,
  boxes: readonly ClusterBox[],
  maxElements: number,
  tileMasks?: Uint32Array
): boolean {
  if (!boxes.length) return true;
  const { width, height } = cluster;
  const view = { camera: uprightCamera(source.camera), width: source.width, height: source.height };
  countByType.fill(0);
  const tiled = {
    camera: view.camera,
    width: view.width,
    height: view.height,
    size: CLUSTER_SIZE,
    tiles: width,
    rows: height,
  };
  let held: Float64Array | undefined;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]!;
    const index = countByType[box.type]!;
    if (tileMasks && (box.type === ClusterElement.AREA_LIGHT || index === MASK_BITS)) return false;
    if (index === maxElements) continue;
    countByType[box.type] = index + 1;
    toView.multiplyMatrices(view.camera.matrixWorldInverse, box.transform);
    if (!boxExtent(view, toView, box.halfSize, extent)) continue;
    const covers =
      box.shape === 'sphere'
        ? spheres.sphere(toView, box.halfSize.x, tiled, (held ??= columns.forView(tiled)))
        : box.shape === 'cone'
          ? outlines.cone(toView, box.halfSize, tiled)
          : outlines.box(corners, tiled);
    mark(cluster, box.type, index, extent, covers, tileMasks);
  }
  return true;
}

/** `division_round_up(pixels, cluster_size)` (`cluster_builder_rd.cpp:338-339`). */
export function tilesAcross(pixels: number): number {
  return Math.floor((pixels - 1) / CLUSTER_SIZE) + 1;
}

/** `adjust_perspective_znear(0.0001)` (`cluster_builder_rd.cpp:470`). */
function rasterNear(camera: ClusterView['camera']): number {
  return (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 0.0001 : camera.near;
}

/** Scratch for one box's corners in view space, overwritten by the next box. */
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const projected = new THREE.Vector3();
const crossing = new THREE.Vector3();

function includePoint(view: ClusterView, extent: BoxExtent, point: THREE.Vector3): void {
  projected.copy(point).applyMatrix4(view.camera.projectionMatrix);
  const x = (projected.x * 0.5 + 0.5) * view.width;
  const y = (0.5 - projected.y * 0.5) * view.height;
  extent.minX = Math.min(extent.minX, x);
  extent.maxX = Math.max(extent.maxX, x);
  extent.minY = Math.min(extent.minY, y);
  extent.maxY = Math.max(extent.maxY, y);
}

/**
 * The rectangle and depth slices past the raster's near plane for one clustered element.
 * @perFrame
 */
function boxExtent(
  view: ClusterView,
  toView: THREE.Matrix4,
  half: THREE.Vector3,
  extent: BoxExtent
): boolean {
  const { camera } = view;
  const near = rasterNear(camera);
  extent.minX = Infinity;
  extent.maxX = -Infinity;
  extent.minY = Infinity;
  extent.maxY = -Infinity;
  let nearest = Infinity;
  let farthest = -Infinity;
  for (let i = 0; i < corners.length; i++) {
    const point = corners[i]!;
    point.set(i & 4 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 1 ? half.z : -half.z);
    point.applyMatrix4(toView);
    const depth = -point.z;
    nearest = Math.min(nearest, depth);
    farthest = Math.max(farthest, depth);
    if (depth >= near) includePoint(view, extent, point);
  }
  if (nearest < near && farthest >= near) {
    for (let i = 0; i < BOX_EDGES.length; i++) {
      const edge = BOX_EDGES[i]!;
      const a = corners[edge[0]]!;
      const b = corners[edge[1]]!;
      if (-a.z < near === -b.z < near) continue;
      includePoint(view, extent, crossing.lerpVectors(a, b, (-near - a.z) / (b.z - a.z)));
    }
  }
  if (extent.maxX < 0 || extent.minX >= view.width || extent.maxY < 0 || extent.minY >= view.height)
    return false;
  extent.fromSlice = touchesNear(camera, toView, half, nearest) ? 0 : sliceOf(nearest, camera.far);
  extent.toSlice = farthest > camera.far ? CLUSTER_Z_SLICES : sliceOf(farthest, camera.far) + 1;
  return true;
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
  covers: (x: number, y: number) => boolean,
  tileMasks?: Uint32Array
): void {
  const { words, width, height, maxElementsDiv32 } = cluster;
  const tileWords = maxElementsDiv32 + CLUSTER_Z_SLICES;
  const fromX = tileOf(extent.minX, width);
  const toX = tileOf(extent.maxX, width);
  const fromY = tileOf(extent.minY, height);
  const toY = tileOf(extent.maxY, height);
  const bit = (1 << (index & 31)) >>> 0;
  const channel = type < ClusterElement.AREA_LIGHT ? type : type - 1;
  for (let y = fromY; y <= toY; y++)
    for (let x = fromX; x <= toX; x++) {
      if (!covers(x, y)) continue;
      if (tileMasks) {
        markMask(words, tileMasks, x + width * y, channel, bit, extent);
        continue;
      }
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

/** scene_forward_clustered.glsl:1166-1180 */
function markMask(
  words: Uint32Array,
  tileMasks: Uint32Array,
  tile: number,
  channel: number,
  bit: number,
  { fromSlice, toSlice }: BoxExtent
): void {
  const tileWord = tile * MASK_CHANNELS + channel;
  const throughIndex = tileMasks[tileWord]! | bit;
  tileMasks[tileWord] = throughIndex;
  let at = (tile * CLUSTER_Z_SLICES + fromSlice) * MASK_CHANNELS + channel;
  for (let slice = fromSlice; slice < toSlice; slice++, at += MASK_CHANNELS) {
    // Indices arrive in order. Keep all tile bits from this slice's first, even bits from other slices.
    const previous = words[at]!;
    const first = previous & -previous;
    words[at] = first ? throughIndex & -first : bit;
  }
}
