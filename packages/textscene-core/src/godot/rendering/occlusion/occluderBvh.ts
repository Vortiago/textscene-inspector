import { FLOATS_PER_TRIANGLE } from '../../math/vector.js';

const LEAF_SIZE = 4;

/** Past this depth, or below this many triangles, a split at the median is cheaper to find. */
const SAH_DEPTH = 64;
const SAH_MIN_TRIANGLES = 16;
const STACK_SIZE = 256;

const BOX_FLOATS = 6;
const BINS = 12;

/** Scratch of one traversal: three renders one view at a time. */
const stack = new Uint32Array(STACK_SIZE);
/** Origin, then direction. */
const ray = new Float64Array(6);
/** One over each component of the direction. */
const inverse = new Float64Array(3);

/** A built BVH: plain arrays, so a worker job can build it and hand the buffers over. */
export interface OccluderBvhArrays {
  /** In leaf order. */
  readonly corners: Float32Array;
  /** Per node: the box's minimum then its maximum. */
  readonly bounds: Float32Array;
  /** Per node: a leaf's first triangle and count, or an inner node's right child and 0. */
  readonly links: Uint32Array;
}

/**
 * The BVH of the triangles `indices` draws from `vertices`, placed by the column-major `transform`.
 * @notPerFrame it runs only when an occluder loads or moves
 */
export function buildOccluderBvh(
  vertices: Float32Array,
  indices: Uint32Array,
  transform: ArrayLike<number>
): OccluderBvhArrays {
  const count = Math.floor(indices.length / 3);
  const corners = new Float32Array(count * FLOATS_PER_TRIANGLE);
  const t = transform;
  for (let corner = 0; corner < count * 3; corner++) {
    const from = indices[corner]! * 3;
    const x = vertices[from]!;
    const y = vertices[from + 1]!;
    const z = vertices[from + 2]!;
    corners[corner * 3] = t[0]! * x + t[4]! * y + t[8]! * z + t[12]!;
    corners[corner * 3 + 1] = t[1]! * x + t[5]! * y + t[9]! * z + t[13]!;
    corners[corner * 3 + 2] = t[2]! * x + t[6]! * y + t[10]! * z + t[14]!;
  }
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;
  const nodeCapacity = Math.max(1, 2 * count);
  const bounds = new Float32Array(nodeCapacity * BOX_FLOATS);
  const links = new Uint32Array(nodeCapacity * 2);
  new Builder(corners, order, bounds, links).build(count);
  const sorted = new Float32Array(count * FLOATS_PER_TRIANGLE);
  for (let i = 0; i < count; i++)
    sorted.set(
      corners.subarray(order[i]! * FLOATS_PER_TRIANGLE, (order[i]! + 1) * FLOATS_PER_TRIANGLE),
      i * FLOATS_PER_TRIANGLE
    );
  return { corners: sorted, bounds, links };
}

export class OccluderBvh {
  private readonly corners: Float32Array;
  private readonly bounds: Float32Array;
  private readonly links: Uint32Array;

  constructor(built: OccluderBvhArrays) {
    this.corners = built.corners;
    this.bounds = built.bounds;
    this.links = built.links;
  }

  /**
   * Stands in for Embree's ray cast (raycast_occlusion_cull.cpp:500), which hits either face of a triangle.
   * @perFrame
   */
  closestHit(origin: ArrayLike<number>, direction: ArrayLike<number>, near: number, far: number): number {
    const { bounds, links } = this;
    ray[0] = origin[0]!;
    ray[1] = origin[1]!;
    ray[2] = origin[2]!;
    ray[3] = direction[0]!;
    ray[4] = direction[1]!;
    ray[5] = direction[2]!;
    inverse[0] = 1 / ray[3]!;
    inverse[1] = 1 / ray[4]!;
    inverse[2] = 1 / ray[5]!;
    let best = far;
    let depth = 0;
    if (enterBox(bounds, 0, near, best) < Infinity) stack[depth++] = 0;
    while (depth > 0) {
      const node = stack[--depth]!;
      const count = links[node * 2 + 1]!;
      if (count > 0) {
        const first = links[node * 2]!;
        for (let t = first; t < first + count; t++) {
          const hit = triangleHit(this.corners, t * FLOATS_PER_TRIANGLE);
          if (hit >= near && hit < best) best = hit;
        }
        continue;
      }
      // Nearer child last, so it pops first and its hit shortens the ray for the other.
      const left = node + 1;
      const right = links[node * 2]!;
      const leftEnter = enterBox(bounds, left, near, best);
      const rightEnter = enterBox(bounds, right, near, best);
      if (leftEnter <= rightEnter) {
        if (rightEnter < Infinity) stack[depth++] = right;
        if (leftEnter < Infinity) stack[depth++] = left;
      } else {
        if (leftEnter < Infinity) stack[depth++] = left;
        stack[depth++] = right;
      }
    }
    return Math.fround(best);
  }
}

/**
 * Where the ray enters the node's box within near..far, or Infinity for a miss.
 * @perFrame
 */
function enterBox(bounds: Float32Array, node: number, near: number, far: number): number {
  const b = node * BOX_FLOATS;
  const tx0 = (bounds[b]! - ray[0]!) * inverse[0]!;
  const tx1 = (bounds[b + 3]! - ray[0]!) * inverse[0]!;
  const ty0 = (bounds[b + 1]! - ray[1]!) * inverse[1]!;
  const ty1 = (bounds[b + 4]! - ray[1]!) * inverse[1]!;
  const tz0 = (bounds[b + 2]! - ray[2]!) * inverse[2]!;
  const tz1 = (bounds[b + 5]! - ray[2]!) * inverse[2]!;
  const enter = Math.max(slabEnter(tx0, tx1), slabEnter(ty0, ty1), slabEnter(tz0, tz1), near);
  const exit = Math.min(slabExit(tx0, tx1), slabExit(ty0, ty1), slabExit(tz0, tz1), far);
  return enter <= exit ? enter : Infinity;
}

// NaN is 0 times an infinite inverse: a ray parallel to a slab, in the plane of its face, stays inside it.
/** @perFrame */
function slabEnter(t0: number, t1: number): number {
  return Number.isNaN(t0) || Number.isNaN(t1) ? -Infinity : Math.min(t0, t1);
}

/** @perFrame */
function slabExit(t0: number, t1: number): number {
  return Number.isNaN(t0) || Number.isNaN(t1) ? Infinity : Math.max(t0, t1);
}

/**
 * Möller-Trumbore, or -1 for a miss.
 * @perFrame
 */
function triangleHit(c: Float32Array, at: number): number {
  const ax = c[at]!;
  const ay = c[at + 1]!;
  const az = c[at + 2]!;
  const e1x = c[at + 3]! - ax;
  const e1y = c[at + 4]! - ay;
  const e1z = c[at + 5]! - az;
  const e2x = c[at + 6]! - ax;
  const e2y = c[at + 7]! - ay;
  const e2z = c[at + 8]! - az;
  const dx = ray[3]!;
  const dy = ray[4]!;
  const dz = ray[5]!;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const tripleProduct = e1x * px + e1y * py + e1z * pz;
  if (tripleProduct === 0) return -1;
  const inverseTriple = 1 / tripleProduct;
  const sx = ray[0]! - ax;
  const sy = ray[1]! - ay;
  const sz = ray[2]! - az;
  const u = (sx * px + sy * py + sz * pz) * inverseTriple;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inverseTriple;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inverseTriple;
}

/** Binned surface-area splits, not Embree's builder: the hits are the same, and the build is short. */
class Builder {
  private nodeCount = 0;
  /** Per triangle: its box, then its centre. */
  private readonly boxes: Float32Array;
  private readonly centres: Float32Array;
  private readonly binBoxes = new Float64Array(BINS * BOX_FLOATS);
  private readonly binCounts = new Uint32Array(BINS);
  /** Per bin boundary: the area and count of the bins left of it. */
  private readonly leftAreas = new Float64Array(BINS);
  private readonly leftCounts = new Uint32Array(BINS);
  private readonly sweep = new Float64Array(BOX_FLOATS);

  constructor(
    corners: Float32Array,
    private readonly order: Uint32Array,
    private readonly bounds: Float32Array,
    private readonly links: Uint32Array
  ) {
    const count = order.length;
    this.boxes = new Float32Array(count * BOX_FLOATS);
    this.centres = new Float32Array(count * 3);
    for (let t = 0; t < count; t++) {
      for (let axis = 0; axis < 3; axis++) {
        const at = t * FLOATS_PER_TRIANGLE + axis;
        const a = corners[at]!;
        const b = corners[at + 3]!;
        const c = corners[at + 6]!;
        this.boxes[t * BOX_FLOATS + axis] = Math.min(a, b, c);
        this.boxes[t * BOX_FLOATS + 3 + axis] = Math.max(a, b, c);
        this.centres[t * 3 + axis] = (a + b + c) / 3;
      }
    }
  }

  build(count: number): void {
    this.node(0, count, 0);
  }

  private node(first: number, count: number, depth: number): number {
    const node = this.nodeCount++;
    this.writeBounds(node, first, count);
    if (count <= LEAF_SIZE) {
      this.links[node * 2] = first;
      this.links[node * 2 + 1] = count;
      return node;
    }
    const isBinned = depth < SAH_DEPTH && count > SAH_MIN_TRIANGLES;
    let middle = isBinned ? this.splitBySurfaceArea(first, count) : first;
    if (middle <= first || middle >= first + count) {
      middle = first + (count >> 1);
      this.selectMedian(first, count, this.longestAxis(node), middle);
    }
    this.node(first, middle - first, depth + 1);
    this.links[node * 2] = this.node(middle, first + count - middle, depth + 1);
    this.links[node * 2 + 1] = 0;
    return node;
  }

  private writeBounds(node: number, first: number, count: number): void {
    const { bounds, boxes, order } = this;
    const b = node * BOX_FLOATS;
    bounds.fill(Infinity, b, b + 3);
    bounds.fill(-Infinity, b + 3, b + 6);
    for (let i = first; i < first + count; i++) {
      const at = order[i]! * BOX_FLOATS;
      for (let axis = 0; axis < 3; axis++) {
        bounds[b + axis] = Math.min(bounds[b + axis]!, boxes[at + axis]!);
        bounds[b + 3 + axis] = Math.max(bounds[b + 3 + axis]!, boxes[at + 3 + axis]!);
      }
    }
  }

  /** The first triangle of the right half after the cheapest binned split, or `first` for none. */
  private splitBySurfaceArea(first: number, count: number): number {
    let bestCost = Infinity;
    let bestAxis = -1;
    let bestBin = 0;
    let low = 0;
    let scale = 0;
    for (let axis = 0; axis < 3; axis++) {
      const range = this.centreRange(first, count, axis);
      if (!(range[1]! > range[0]!)) continue;
      const axisScale = BINS / (range[1]! - range[0]!);
      this.fillBins(first, count, axis, range[0]!, axisScale);
      const split = this.cheapestBin();
      if (split.cost < bestCost) {
        bestCost = split.cost;
        bestAxis = axis;
        bestBin = split.bin;
        low = range[0]!;
        scale = axisScale;
      }
    }
    if (bestAxis < 0) return first;
    return this.partition(first, count, bestAxis, low, scale, bestBin);
  }

  private readonly range = new Float64Array(2);

  private centreRange(first: number, count: number, axis: number): Float64Array {
    let low = Infinity;
    let high = -Infinity;
    for (let i = first; i < first + count; i++) {
      const centre = this.centres[this.order[i]! * 3 + axis]!;
      low = Math.min(low, centre);
      high = Math.max(high, centre);
    }
    this.range[0] = low;
    this.range[1] = high;
    return this.range;
  }

  private fillBins(first: number, count: number, axis: number, low: number, scale: number): void {
    const { binBoxes, binCounts, boxes, centres, order } = this;
    binCounts.fill(0);
    for (let bin = 0; bin < BINS; bin++) emptyBox(binBoxes, bin * BOX_FLOATS);
    for (let i = first; i < first + count; i++) {
      const t = order[i]!;
      const bin = binOf(centres[t * 3 + axis]!, low, scale);
      binCounts[bin]! += 1;
      growBox(binBoxes, bin * BOX_FLOATS, boxes, t * BOX_FLOATS);
    }
  }

  private readonly split = { cost: Infinity, bin: 0 };

  /** The bin boundary with the lowest surface-area cost: bins before `bin` go left. */
  private cheapestBin(): { cost: number; bin: number } {
    const { binBoxes, binCounts, leftAreas, leftCounts, sweep } = this;
    emptyBox(sweep, 0);
    let counted = 0;
    for (let bin = 1; bin < BINS; bin++) {
      growBox(sweep, 0, binBoxes, (bin - 1) * BOX_FLOATS);
      counted += binCounts[bin - 1]!;
      leftAreas[bin] = halfArea(sweep);
      leftCounts[bin] = counted;
    }
    emptyBox(sweep, 0);
    counted = 0;
    this.split.cost = Infinity;
    for (let bin = BINS - 1; bin >= 1; bin--) {
      growBox(sweep, 0, binBoxes, bin * BOX_FLOATS);
      counted += binCounts[bin]!;
      if (counted === 0 || leftCounts[bin] === 0) continue;
      const cost = leftAreas[bin]! * leftCounts[bin]! + halfArea(sweep) * counted;
      if (cost < this.split.cost) {
        this.split.cost = cost;
        this.split.bin = bin;
      }
    }
    return this.split;
  }

  private partition(
    first: number,
    count: number,
    axis: number,
    low: number,
    scale: number,
    bin: number
  ): number {
    const { order, centres } = this;
    let i = first;
    let j = first + count - 1;
    while (i <= j) {
      if (binOf(centres[order[i]! * 3 + axis]!, low, scale) < bin) {
        i++;
        continue;
      }
      const swapped = order[i]!;
      order[i] = order[j]!;
      order[j] = swapped;
      j--;
    }
    return i;
  }

  private longestAxis(node: number): number {
    const b = node * BOX_FLOATS;
    let longest = 0;
    for (let axis = 1; axis < 3; axis++) {
      if (this.extent(b, axis) > this.extent(b, longest)) longest = axis;
    }
    return longest;
  }

  private extent(b: number, axis: number): number {
    return this.bounds[b + 3 + axis]! - this.bounds[b + axis]!;
  }

  /** Quickselect, so the triangles before `nth` have the lower centres. */
  private selectMedian(first: number, count: number, axis: number, nth: number): void {
    const { order, centres } = this;
    let low = first;
    let high = first + count - 1;
    while (low < high) {
      const pivot = centres[order[(low + high) >> 1]! * 3 + axis]!;
      let i = low;
      let j = high;
      while (i <= j) {
        while (centres[order[i]! * 3 + axis]! < pivot) i++;
        while (centres[order[j]! * 3 + axis]! > pivot) j--;
        if (i <= j) {
          const swapped = order[i]!;
          order[i] = order[j]!;
          order[j] = swapped;
          i++;
          j--;
        }
      }
      if (nth <= j) high = j;
      else if (nth >= i) low = i;
      else return;
    }
  }
}

function binOf(centre: number, low: number, scale: number): number {
  return Math.min(BINS - 1, Math.floor((centre - low) * scale));
}

function emptyBox(box: Float64Array, at: number): void {
  box[at] = box[at + 1] = box[at + 2] = Infinity;
  box[at + 3] = box[at + 4] = box[at + 5] = -Infinity;
}

function growBox(box: Float64Array, at: number, by: Float32Array | Float64Array, from: number): void {
  for (let axis = 0; axis < 3; axis++) {
    box[at + axis] = Math.min(box[at + axis]!, by[from + axis]!);
    box[at + 3 + axis] = Math.max(box[at + 3 + axis]!, by[from + 3 + axis]!);
  }
}

/** Half the surface area of the box at the start of `box`: the cost compares areas, so the half is enough. */
function halfArea(box: Float64Array): number {
  const x = box[3]! - box[0]!;
  const y = box[4]! - box[1]!;
  const z = box[5]! - box[2]!;
  return x * y + y * z + z * x;
}
