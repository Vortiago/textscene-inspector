const LEAF_SIZE = 4;

/** A median split keeps the tree within 2 log2(n) levels. */
const STACK_SIZE = 128;

const TRIANGLE_FLOATS = 9;

/** Scratch of one traversal: three renders one view at a time. */
const stack = new Uint32Array(STACK_SIZE);
/** Origin, then direction. */
const ray = new Float64Array(6);

export class OccluderBvh {
  /** In leaf order. */
  private readonly corners: Float32Array;
  /** Per node: the box's minimum then its maximum. */
  private readonly bounds: Float32Array;
  /** Per node: a leaf's first triangle and count, or an inner node's right child and 0. */
  private readonly links: Uint32Array;

  constructor(vertices: Float32Array, indices: Uint32Array) {
    const count = Math.floor(indices.length / 3);
    const corners = new Float32Array(count * TRIANGLE_FLOATS);
    for (let t = 0; t < count * 3; t++)
      corners.set(vertices.subarray(indices[t]! * 3, indices[t]! * 3 + 3), t * 3);
    const order = Uint32Array.from({ length: count }, (_, t) => t);
    const nodeCapacity = Math.max(1, 2 * count);
    this.bounds = new Float32Array(nodeCapacity * 6);
    this.links = new Uint32Array(nodeCapacity * 2);
    new Builder(corners, order, this.bounds, this.links).build(count);
    this.corners = new Float32Array(count * TRIANGLE_FLOATS);
    for (let t = 0; t < count; t++)
      this.corners.set(
        corners.subarray(order[t]! * TRIANGLE_FLOATS, (order[t]! + 1) * TRIANGLE_FLOATS),
        t * TRIANGLE_FLOATS
      );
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
    const ix = 1 / ray[3]!;
    const iy = 1 / ray[4]!;
    const iz = 1 / ray[5]!;
    let best = far;
    let depth = 0;
    stack[depth++] = 0;
    while (depth > 0) {
      const node = stack[--depth]!;
      const b = node * 6;
      const tx0 = (bounds[b]! - ray[0]!) * ix;
      const tx1 = (bounds[b + 3]! - ray[0]!) * ix;
      const ty0 = (bounds[b + 1]! - ray[1]!) * iy;
      const ty1 = (bounds[b + 4]! - ray[1]!) * iy;
      const tz0 = (bounds[b + 2]! - ray[2]!) * iz;
      const tz1 = (bounds[b + 5]! - ray[2]!) * iz;
      const enter = Math.max(Math.min(tx0, tx1), Math.min(ty0, ty1), Math.min(tz0, tz1), near);
      const exit = Math.min(Math.max(tx0, tx1), Math.max(ty0, ty1), Math.max(tz0, tz1), best);
      if (!(enter <= exit)) continue;
      const count = links[node * 2 + 1]!;
      if (count === 0) {
        stack[depth++] = links[node * 2]!;
        stack[depth++] = node + 1;
        continue;
      }
      const first = links[node * 2]!;
      for (let t = first; t < first + count; t++) {
        const hit = triangleHit(this.corners, t * TRIANGLE_FLOATS);
        if (hit >= near && hit < best) best = hit;
      }
    }
    return Math.fround(best);
  }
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
  const determinant = e1x * px + e1y * py + e1z * pz;
  if (determinant === 0) return -1;
  const inverse = 1 / determinant;
  const sx = ray[0]! - ax;
  const sy = ray[1]! - ay;
  const sz = ray[2]! - az;
  const u = (sx * px + sy * py + sz * pz) * inverse;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inverse;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inverse;
}

/** A median split, not Embree's: the hits are the same, and the build is short. */
class Builder {
  private nodeCount = 0;
  private readonly centres: Float32Array;

  constructor(
    private readonly corners: Float32Array,
    private readonly order: Uint32Array,
    private readonly bounds: Float32Array,
    private readonly links: Uint32Array
  ) {
    const count = order.length;
    this.centres = new Float32Array(count * 3);
    for (let t = 0; t < count; t++) {
      for (let axis = 0; axis < 3; axis++) {
        const at = t * TRIANGLE_FLOATS + axis;
        this.centres[t * 3 + axis] = (corners[at]! + corners[at + 3]! + corners[at + 6]!) / 3;
      }
    }
  }

  build(count: number): void {
    this.node(0, count);
  }

  private node(first: number, count: number): number {
    const node = this.nodeCount++;
    this.writeBounds(node, first, count);
    if (count <= LEAF_SIZE) {
      this.links[node * 2] = first;
      this.links[node * 2 + 1] = count;
      return node;
    }
    const half = count >> 1;
    this.selectMedian(first, count, this.longestAxis(node), first + half);
    this.node(first, half);
    this.links[node * 2] = this.node(first + half, count - half);
    this.links[node * 2 + 1] = 0;
    return node;
  }

  private writeBounds(node: number, first: number, count: number): void {
    const { bounds, corners, order } = this;
    const b = node * 6;
    bounds.fill(Infinity, b, b + 3);
    bounds.fill(-Infinity, b + 3, b + 6);
    for (let i = first; i < first + count; i++) {
      const at = order[i]! * TRIANGLE_FLOATS;
      for (let k = 0; k < TRIANGLE_FLOATS; k++) {
        const axis = k % 3;
        bounds[b + axis] = Math.min(bounds[b + axis]!, corners[at + k]!);
        bounds[b + 3 + axis] = Math.max(bounds[b + 3 + axis]!, corners[at + k]!);
      }
    }
  }

  private longestAxis(node: number): number {
    const b = node * 6;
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
    const key = (i: number) => centres[order[i]! * 3 + axis]!;
    let [low, high] = [first, first + count - 1];
    while (low < high) {
      const pivot = key((low + high) >> 1);
      let [i, j] = [low, high];
      while (i <= j) {
        while (key(i) < pivot) i++;
        while (key(j) > pivot) j--;
        if (i <= j) {
          [order[i], order[j]] = [order[j]!, order[i]!];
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
