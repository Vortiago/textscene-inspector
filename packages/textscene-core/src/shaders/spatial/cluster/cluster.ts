import * as THREE from 'three';

/** `ClusterBuilderRD::ElementType`, the order of the types in `cluster_buffer` (`cluster_builder_rd.h:154-160`). */
export const ClusterElement = {
  OMNI_LIGHT: 0,
  SPOT_LIGHT: 1,
  DECAL: 2,
  REFLECTION_PROBE: 3,
} as const;

const ELEMENT_TYPES = 4;

/** `rendering/limits/cluster_builder/max_clustered_elements` (`rendering_server.cpp:3836`). */
export const MAX_CLUSTERED_ELEMENTS_DEFAULT = 512;

/** `cluster_size` (`cluster_builder_rd.h:196`), as a shift. */
const CLUSTER_SHIFT = 5;
const CLUSTER_SIZE = 1 << CLUSTER_SHIFT;

/** The depth slices of each tile (`cluster_store.glsl:86-104`). */
const Z_SLICES = 32;

/** A decal's or a probe's box: `add_box`'s transform and half size (`cluster_builder_rd.h:346`). */
export interface ClusterBox {
  readonly type: typeof ClusterElement.DECAL | typeof ClusterElement.REFLECTION_PROBE;
  /** Box space to world space. */
  readonly transform: THREE.Matrix4;
  readonly halfSize: THREE.Vector3;
}

/** The view a cluster is built for: its camera and its size in pixels. */
export interface ClusterView {
  readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly width: number;
  readonly height: number;
}

/** `cluster_buffer` and the `implementation_data` members that read it (`render_forward_clustered.cpp:711-717`). */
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

/**
 * The cluster of `boxes` in `view`, each numbered within its type in the order given. Godot rasterises
 * each box with `atomicOr` (`cluster_render.glsl`), which WebGL 2 has not. This marks every tile and
 * slice the box's bounds reach, a superset of Godot's, and the template tests each box per pixel.
 */
export function buildCluster(
  view: ClusterView,
  boxes: readonly ClusterBox[],
  maxElements = MAX_CLUSTERED_ELEMENTS_DEFAULT
): Cluster {
  const width = Math.floor((view.width - 1) / CLUSTER_SIZE) + 1;
  const height = Math.floor((view.height - 1) / CLUSTER_SIZE) + 1;
  const maxElementsDiv32 = maxElements / 32;
  const tileWords = maxElementsDiv32 + Z_SLICES;
  const cluster: Cluster = {
    words: new Uint32Array(width * height * ELEMENT_TYPES * tileWords),
    shift: CLUSTER_SHIFT,
    width,
    height,
    typeSize: width * height * tileWords,
    maxElementsDiv32,
  };
  const countByType = new Array<number>(ELEMENT_TYPES).fill(0);
  const toView = new THREE.Matrix4();
  for (const box of boxes) {
    const index = countByType[box.type]!;
    if (index === maxElements) continue;
    countByType[box.type] = index + 1;
    toView.multiplyMatrices(view.camera.matrixWorldInverse, box.transform);
    const extent = boxExtent(view, toView, box.halfSize);
    if (extent) mark(cluster, box.type, index, extent);
  }
  return cluster;
}

/** The view's near plane for the raster: `adjust_perspective_znear(0.0001)` (`cluster_builder_rd.cpp:470`). */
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
  extent.toSlice = farthest > camera.far ? Z_SLICES : sliceOf(farthest, camera.far) + 1;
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
  return Math.min(Math.max(Math.floor((depth / far) * Z_SLICES), 0), Z_SLICES - 1);
}

/** Sets the element's bit and widens each slice's index range in every tile of `extent` (`cluster_store.glsl:73-111`). */
function mark(cluster: Cluster, type: number, index: number, extent: BoxExtent): void {
  const { words, width, height, maxElementsDiv32 } = cluster;
  const tileWords = maxElementsDiv32 + Z_SLICES;
  const fromX = Math.max(Math.floor(extent.minX) >> CLUSTER_SHIFT, 0);
  const toX = Math.min(Math.floor(extent.maxX) >> CLUSTER_SHIFT, width - 1);
  const fromY = Math.max(Math.floor(extent.minY) >> CLUSTER_SHIFT, 0);
  const toY = Math.min(Math.floor(extent.maxY) >> CLUSTER_SHIFT, height - 1);
  const bit = (1 << (index & 31)) >>> 0;
  for (let y = fromY; y <= toY; y++)
    for (let x = fromX; x <= toX; x++) {
      const tile = (x + width * y + type * width * height) * tileWords;
      const bitsAt = tile + (index >> 5);
      words[bitsAt] = words[bitsAt]! | bit;
      for (let slice = extent.fromSlice; slice < extent.toSlice; slice++) {
        const at = tile + maxElementsDiv32 + slice;
        const range = words[at] || 0xffff;
        const lowest = Math.min(index, range & 0xffff);
        const highest = Math.max(index + 1, range >>> 16);
        words[at] = lowest | (highest << 16);
      }
    }
}
