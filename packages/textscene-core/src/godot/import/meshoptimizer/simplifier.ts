/*
 * Ported from meshoptimizer 1.0's `meshopt_simplifyWithAttributes` and `meshopt_simplifyScale`
 * (thirdparty/meshoptimizer/simplifier.cpp in Godot 4.6.3), under the MIT licence:
 *
 *   Copyright (c) 2016-2025 Arseny Kapoulkine
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 */

// Each step rounds to single precision as in C++: the triangles depend on the order of collapse errors.
const f = Math.fround;

/** `meshopt_SimplifyLockBorder` (meshoptimizer.h:414). */
export const SIMPLIFY_LOCK_BORDER = 1 << 0;
/** `meshopt_SimplifySparse` (meshoptimizer.h:416). */
export const SIMPLIFY_SPARSE = 1 << 1;
/** `meshopt_SimplifyErrorAbsolute` (meshoptimizer.h:418). */
export const SIMPLIFY_ERROR_ABSOLUTE = 1 << 2;
/** `meshopt_SimplifyPrune` (meshoptimizer.h:420). */
export const SIMPLIFY_PRUNE = 1 << 3;
/** `meshopt_SimplifyRegularize` (meshoptimizer.h:422). */
export const SIMPLIFY_REGULARIZE = 1 << 4;

const FLT_MAX = f(3.4028234663852886e38);
const NONE = 0xffffffff;

const KIND_MANIFOLD = 0;
const KIND_BORDER = 1;
const KIND_SEAM = 2;
const KIND_LOCKED = 4;
const KIND_COUNT = 5;

/** simplifier.cpp:305 without Complex, which only the permissive option makes and Godot never sets. */
const CAN_COLLAPSE = [1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0];
/** `kHasOpposite` (simplifier.cpp:318). */
const HAS_OPPOSITE = [1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0];

/** The lanes of a `Quadric` (simplifier.cpp:667). */
const A00 = 0;
const A11 = 1;
const A22 = 2;
const A10 = 3;
const A20 = 4;
const A21 = 5;
const B0 = 6;
const B1 = 7;
const B2 = 8;
const C = 9;
const W = 10;
const QUADRIC = 11;
/** The lanes of a `QuadricGrad` (simplifier.cpp:675): gx, gy, gz, gw. */
const GRAD = 4;

/** A simplified index list and its error, relative to the mesh extent unless the options say absolute. */
export interface Simplified {
  readonly indices: Uint32Array;
  readonly error: number;
}

/** simplifier.cpp:2632 without a vertex lock; `attributes` holds one float a vertex for each weight. */
export function simplifyWithAttributes(
  indices: ArrayLike<number>,
  positions: Float32Array,
  attributes: Float32Array,
  attributeWeights: readonly number[],
  targetIndexCount: number,
  targetError: number,
  options: number
): Simplified {
  return new Simplifier(indices, positions, attributes, attributeWeights, options).run(
    targetIndexCount,
    targetError
  );
}

/** `meshopt_simplifyScale` (simplifier.cpp:2934): the largest extent of the positions' box. */
export function simplifyScale(positions: Float32Array): number {
  return extentOf(positions, positions.length / 3, null).extent;
}

interface Extent {
  extent: number;
  min: [number, number, number];
}

function extentOf(positions: Float32Array, vertexCount: number, sparseRemap: Uint32Array | null): Extent {
  const min: [number, number, number] = [FLT_MAX, FLT_MAX, FLT_MAX];
  const max: [number, number, number] = [-FLT_MAX, -FLT_MAX, -FLT_MAX];
  for (let i = 0; i < vertexCount; i++) {
    const ri = sparseRemap ? sparseRemap[i]! : i;
    for (let j = 0; j < 3; j++) {
      const value = positions[ri * 3 + j]!;
      min[j] = min[j]! > value ? value : min[j]!;
      max[j] = max[j]! < value ? value : max[j]!;
    }
  }
  let extent = 0;
  for (let j = 0; j < 3; j++) {
    const span = f(max[j]! - min[j]!);
    extent = span < extent ? extent : span;
  }
  return { extent, min };
}

/** `hashBuckets2` (simplifier.cpp:165). */
function hashBuckets(count: number): number {
  let buckets = 1;
  while (buckets < count + Math.floor(count / 4)) buckets *= 2;
  return buckets;
}

/** The slot of `key`, or the empty slot it goes in (simplifier.cpp:175). */
function hashLookup(
  table: Uint32Array,
  hash: (key: number) => number,
  equal: (item: number, key: number) => boolean,
  key: number
): number {
  const hashmod = table.length - 1;
  let bucket = hash(key) & hashmod;
  for (let probe = 0; probe <= hashmod; probe++) {
    const item = table[bucket]!;
    if (item === NONE || equal(item, key)) return bucket;
    bucket = (bucket + probe + 1) & hashmod;
  }
  throw new Error(`expected a free slot in a hash table of ${table.length}, found none`);
}

/** The position bits, with negative zero as zero and the high bits mixed down (simplifier.cpp:118-128). */
function scrambled(bits: number): number {
  const x = bits === 0x80000000 ? 0 : bits;
  return (x ^ (x >>> 17)) >>> 0;
}

/** `normalize` (simplifier.cpp:702) of three lanes at `at`, returning the length. */
function normalize(v: Float32Array, at: number): number {
  const length = f(
    Math.sqrt(f(f(f(v[at]! * v[at]!) + f(v[at + 1]! * v[at + 1]!)) + f(v[at + 2]! * v[at + 2]!)))
  );
  if (length > 0) {
    v[at] = f(v[at]! / length);
    v[at + 1] = f(v[at + 1]! / length);
    v[at + 2] = f(v[at + 2]! / length);
  }
  return length;
}

function dot(a: Float32Array, ai: number, b: Float32Array, bi: number): number {
  return f(f(f(a[ai]! * b[bi]!) + f(a[ai + 1]! * b[bi + 1]!)) + f(a[ai + 2]! * b[bi + 2]!));
}

/** `cross(p1 - p0, p2 - p0)` into `out`, with `p10` and `p20` left in their scratch. */
function triangleNormal(
  positions: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  out: Float32Array
): void {
  for (let j = 0; j < 3; j++) {
    p10[j] = f(positions[i1 * 3 + j]! - positions[i0 * 3 + j]!);
    p20[j] = f(positions[i2 * 3 + j]! - positions[i0 * 3 + j]!);
  }
  out[0] = f(f(p10[1]! * p20[2]!) - f(p10[2]! * p20[1]!));
  out[1] = f(f(p10[2]! * p20[0]!) - f(p10[0]! * p20[2]!));
  out[2] = f(f(p10[0]! * p20[1]!) - f(p10[1]! * p20[0]!));
}

/** Scratch, written and read inside one call of the functions below. */
const p10 = new Float32Array(3);
const p20 = new Float32Array(3);
const normal = new Float32Array(3);
const ed = new Float32Array(3);
const nbd = new Float32Array(3);

/** `quadricAdd` (simplifier.cpp:716) of `count` lanes. */
function add(q: Float32Array, qi: number, r: Float32Array, ri: number, count: number): void {
  for (let lane = 0; lane < count; lane++) q[qi + lane] = q[qi + lane]! + r[ri + lane]!;
}

/** `quadricEval` (simplifier.cpp:750). */
function quadricEval(q: Float32Array, qi: number, v: Float32Array, vi: number): number {
  const [x, y, z] = [v[vi]!, v[vi + 1]!, v[vi + 2]!];
  let rx = f(q[qi + B0]! + f(q[qi + A10]! * y));
  let ry = f(q[qi + B1]! + f(q[qi + A21]! * z));
  let rz = f(q[qi + B2]! + f(q[qi + A20]! * x));
  rx = f(f(rx * 2) + f(q[qi + A00]! * x));
  ry = f(f(ry * 2) + f(q[qi + A11]! * y));
  rz = f(f(rz * 2) + f(q[qi + A22]! * z));
  let r = q[qi + C]!;
  r = f(r + f(rx * x));
  r = f(r + f(ry * y));
  return f(r + f(rz * z));
}

/** `quadricError` (simplifier.cpp:776): the position error, normalised by the weight. */
function quadricError(q: Float32Array, qi: number, v: Float32Array, vi: number): number {
  const r = quadricEval(q, qi, v, vi);
  const s = q[qi + W] === 0 ? 0 : f(1 / q[qi + W]!);
  return f(Math.abs(r) * s);
}

/** `quadricError` (simplifier.cpp:784) with the attribute gradients at `gi` and the attributes at `ai`. */
function attributeError(
  q: Float32Array,
  qi: number,
  g: Float32Array,
  gi: number,
  attributeCount: number,
  v: Float32Array,
  vi: number,
  a: Float32Array,
  ai: number
): number {
  let r = quadricEval(q, qi, v, vi);
  for (let k = 0; k < attributeCount; k++) {
    const value = a[ai + k]!;
    const at = gi + k * GRAD;
    const gradient = f(
      f(f(f(v[vi]! * g[at]!) + f(v[vi + 1]! * g[at + 1]!)) + f(v[vi + 2]! * g[at + 2]!)) + g[at + 3]!
    );
    r = f(r + f(value * f(f(value * q[qi + W]!) - f(2 * gradient))));
  }
  return f(Math.abs(r));
}

/** `quadricFromPlane` (simplifier.cpp:801). */
function fromPlane(q: Float32Array, a: number, b: number, c: number, d: number, w: number): void {
  const [aw, bw, cw, dw] = [f(a * w), f(b * w), f(c * w), f(d * w)];
  q[A00] = f(a * aw);
  q[A11] = f(b * bw);
  q[A22] = f(c * cw);
  q[A10] = f(a * bw);
  q[A20] = f(a * cw);
  q[A21] = f(b * cw);
  q[B0] = f(a * dw);
  q[B1] = f(b * dw);
  q[B2] = f(c * dw);
  q[C] = f(d * dw);
  q[W] = w;
}

/** `quadricFromPoint` (simplifier.cpp:821). */
function fromPoint(q: Float32Array, v: Float32Array, vi: number, w: number): void {
  const [x, y, z] = [v[vi]!, v[vi + 1]!, v[vi + 2]!];
  q[A00] = q[A11] = q[A22] = w;
  q[A10] = q[A20] = q[A21] = 0;
  q[B0] = f(-x * w);
  q[B1] = f(-y * w);
  q[B2] = f(-z * w);
  q[C] = f(f(f(f(x * x) + f(y * y)) + f(z * z)) * w);
  q[W] = w;
}

/** `quadricFromTriangle` (simplifier.cpp:832). */
function fromTriangle(
  q: Float32Array,
  positions: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  weight: number
) {
  triangleNormal(positions, i0, i1, i2, normal);
  const area = normalize(normal, 0);
  const distance = dot(normal, 0, positions, i0 * 3);
  fromPlane(q, normal[0]!, normal[1]!, normal[2]!, -distance, f(f(Math.sqrt(area)) * weight));
}

/** `quadricFromTriangleEdge` (simplifier.cpp:847). */
function fromTriangleEdge(
  q: Float32Array,
  positions: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  weight: number
): void {
  for (let j = 0; j < 3; j++) {
    p10[j] = f(positions[i1 * 3 + j]! - positions[i0 * 3 + j]!);
    p20[j] = f(positions[i2 * 3 + j]! - positions[i0 * 3 + j]!);
  }
  const lengthsq = dot(p10, 0, p10, 0);
  const length = f(Math.sqrt(lengthsq));
  const p20p = dot(p20, 0, p10, 0);
  for (let j = 0; j < 3; j++) normal[j] = f(f(p20[j]! * lengthsq) - f(p10[j]! * p20p));
  normalize(normal, 0);
  const distance = dot(normal, 0, positions, i0 * 3);
  fromPlane(q, normal[0]!, normal[1]!, normal[2]!, -distance, f(length * weight));
}

/** `quadricFromAttributes` (simplifier.cpp:870), the gradients into `g` from lane 0. */
function fromAttributes(
  q: Float32Array,
  g: Float32Array,
  positions: Float32Array,
  attributes: Float32Array,
  attributeCount: number,
  i0: number,
  i1: number,
  i2: number
): void {
  triangleNormal(positions, i0, i1, i2, normal);
  const w = f(f(Math.sqrt(dot(normal, 0, normal, 0))) * 0.5);
  const d00 = dot(p10, 0, p10, 0);
  const d01 = dot(p10, 0, p20, 0);
  const d11 = dot(p20, 0, p20, 0);
  const denom = f(f(d00 * d11) - f(d01 * d01));
  const denomr = denom === 0 ? 0 : f(1 / denom);
  const g1 = [0, 1, 2].map((j) => f(f(f(d11 * p10[j]!) - f(d01 * p20[j]!)) * denomr));
  const g2 = [0, 1, 2].map((j) => f(f(f(d00 * p20[j]!) - f(d01 * p10[j]!)) * denomr));

  q.fill(0);
  q[W] = w;
  const [x0, y0, z0] = [positions[i0 * 3]!, positions[i0 * 3 + 1]!, positions[i0 * 3 + 2]!];
  for (let k = 0; k < attributeCount; k++) {
    const a0 = attributes[i0 * attributeCount + k]!;
    const a1 = attributes[i1 * attributeCount + k]!;
    const a2 = attributes[i2 * attributeCount + k]!;
    const [d1, d2] = [f(a1 - a0), f(a2 - a0)];
    const gx = f(f(g1[0]! * d1) + f(g2[0]! * d2));
    const gy = f(f(g1[1]! * d1) + f(g2[1]! * d2));
    const gz = f(f(g1[2]! * d1) + f(g2[2]! * d2));
    const gw = f(f(f(a0 - f(x0 * gx)) - f(y0 * gy)) - f(z0 * gz));

    q[A00] = q[A00]! + f(w * f(gx * gx));
    q[A11] = q[A11]! + f(w * f(gy * gy));
    q[A22] = q[A22]! + f(w * f(gz * gz));
    q[A10] = q[A10]! + f(w * f(gy * gx));
    q[A20] = q[A20]! + f(w * f(gz * gx));
    q[A21] = q[A21]! + f(w * f(gz * gy));
    q[B0] = q[B0]! + f(w * f(gx * gw));
    q[B1] = q[B1]! + f(w * f(gy * gw));
    q[B2] = q[B2]! + f(w * f(gz * gw));
    q[C] = q[C]! + f(w * f(gw * gw));

    g[k * GRAD] = f(w * gx);
    g[k * GRAD + 1] = f(w * gy);
    g[k * GRAD + 2] = f(w * gz);
    g[k * GRAD + 3] = f(w * gw);
  }
}

/** `hasTriangleFlip` (simplifier.cpp:1178): does triangle abc flip when c moves to d? */
function hasTriangleFlip(positions: Float32Array, a: number, b: number, c: number, d: number): boolean {
  triangleNormal(positions, a, b, c, normal);
  for (let j = 0; j < 3; j++) ed[j] = f(positions[d * 3 + j]! - positions[a * 3 + j]!);
  nbd[0] = f(f(p10[1]! * ed[2]!) - f(p10[2]! * ed[1]!));
  nbd[1] = f(f(p10[2]! * ed[0]!) - f(p10[0]! * ed[2]!));
  nbd[2] = f(f(p10[0]! * ed[1]!) - f(p10[1]! * ed[0]!));
  const ndp = dot(normal, 0, nbd, 0);
  const abc = dot(normal, 0, normal, 0);
  const abd = dot(nbd, 0, nbd, 0);
  return ndp <= f(0.25 * f(Math.sqrt(f(abc * abd))));
}

/** The state of one `meshopt_simplifyEdge` call (simplifier.cpp:2340). */
class Simplifier {
  private readonly result: Uint32Array;
  private readonly sparseRemap: Uint32Array | null;
  private readonly vertexCount: number;
  private readonly offsets: Uint32Array;
  private readonly next: Uint32Array;
  private readonly prev: Uint32Array;
  private readonly remap: Uint32Array;
  private readonly wedge: Uint32Array;
  private readonly kind: Uint8Array;
  private readonly loop: Uint32Array;
  private readonly loopback: Uint32Array;
  private readonly positions: Float32Array;
  private readonly vertexScale: number;
  private readonly attributeCount: number;
  private readonly attributes: Float32Array;
  private readonly vertexQuadrics: Float32Array;
  private readonly attributeQuadrics: Float32Array;
  private readonly attributeGradients: Float32Array;

  constructor(
    indices: ArrayLike<number>,
    sourcePositions: Float32Array,
    sourceAttributes: Float32Array,
    attributeWeights: readonly number[],
    private readonly options: number
  ) {
    this.result = Uint32Array.from(indices);
    const sourceVertexCount = sourcePositions.length / 3;
    this.sparseRemap = options & SIMPLIFY_SPARSE ? this.buildSparseRemap(sourceVertexCount) : null;
    const vertexCount = this.sparseRemap ? this.sparseRemap.length : sourceVertexCount;
    this.vertexCount = vertexCount;

    this.offsets = new Uint32Array(vertexCount + 1);
    this.next = new Uint32Array(this.result.length);
    this.prev = new Uint32Array(this.result.length);
    this.updateEdgeAdjacency(this.result.length, null);

    this.remap = new Uint32Array(vertexCount);
    this.wedge = new Uint32Array(vertexCount);
    this.buildPositionRemap(sourcePositions);

    this.kind = new Uint8Array(vertexCount);
    this.loop = new Uint32Array(vertexCount);
    this.loopback = new Uint32Array(vertexCount);
    this.classifyVertices();

    this.positions = new Float32Array(vertexCount * 3);
    this.vertexScale = this.rescalePositions(sourcePositions);

    const used = attributeWeights.flatMap((weight, k) => (weight > 0 ? [k] : []));
    this.attributeCount = used.length;
    this.attributes = new Float32Array(vertexCount * used.length);
    const sourceStride = attributeWeights.length;
    for (let i = 0; i < vertexCount; i++) {
      const ri = this.sparseRemap ? this.sparseRemap[i]! : i;
      used.forEach((rk, k) => {
        this.attributes[i * used.length + k] = f(
          sourceAttributes[ri * sourceStride + rk]! * attributeWeights[rk]!
        );
      });
    }

    this.vertexQuadrics = new Float32Array(vertexCount * QUADRIC);
    this.attributeQuadrics = new Float32Array(used.length ? vertexCount * QUADRIC : 0);
    this.attributeGradients = new Float32Array(vertexCount * used.length * GRAD);
    this.fillFaceQuadrics();
    this.fillVertexQuadrics();
    this.fillEdgeQuadrics();
    if (this.attributeCount) this.fillAttributeQuadrics();
  }

  /** The main loop and the prune cleanup of `meshopt_simplifyEdge` (simplifier.cpp:2457-2559). */
  run(targetIndexCount: number, targetError: number): Simplified {
    const { result, vertexCount, options } = this;
    const prunes = (options & SIMPLIFY_PRUNE) !== 0;
    const components = prunes ? this.buildComponents() : null;
    const componentErrors = components ? this.measureComponents(components) : new Float32Array(0);
    const prune = { nextError: 0, count: 0 };
    if (components) {
      prune.nextError = FLT_MAX;
      for (const error of componentErrors)
        prune.nextError = prune.nextError > error ? error : prune.nextError;
    }

    const capacity = this.boundEdgeCollapses();
    const collapses: Collapses = {
      v0: new Uint32Array(capacity),
      v1: new Uint32Array(capacity),
      isBidirectional: new Uint8Array(capacity),
      errors: new Float32Array(capacity),
      count: 0,
    };
    const order = new Uint32Array(capacity);
    const collapseRemap = new Uint32Array(vertexCount);
    const collapseLocked = new Uint8Array(vertexCount);

    let resultCount = result.length;
    const errors = { result: 0, vertex: 0 };
    const errorScale = options & SIMPLIFY_ERROR_ABSOLUTE ? this.vertexScale : 1;
    const errorLimit = f(f(targetError * targetError) / f(errorScale * errorScale));

    while (resultCount > targetIndexCount) {
      this.updateEdgeAdjacency(resultCount, this.remap);
      this.pickEdgeCollapses(collapses, capacity, resultCount);
      if (collapses.count === 0) break;
      this.rankEdgeCollapses(collapses);
      sortEdgeCollapses(order, collapses);

      const triangleCollapseGoal = Math.floor((resultCount - targetIndexCount) / 3);
      for (let i = 0; i < vertexCount; i++) collapseRemap[i] = i;
      collapseLocked.fill(0);
      const committed = this.performEdgeCollapses(
        collapseRemap,
        collapseLocked,
        collapses,
        order,
        triangleCollapseGoal,
        errorLimit,
        errors
      );
      if (committed === 0) break;

      this.updateQuadrics(collapseRemap, errors);
      errors.vertex = this.attributeCount === 0 ? errors.result : errors.vertex;
      this.remapEdgeLoops(this.loop, collapseRemap);
      this.remapEdgeLoops(this.loopback, collapseRemap);
      resultCount = this.remapIndexBuffer(resultCount, collapseRemap);

      if (components && resultCount > targetIndexCount && prune.nextError <= errors.vertex)
        resultCount = this.pruneComponents(resultCount, components, componentErrors, errors.vertex, prune);
    }

    let isNextErrorStale = true;
    while (components && resultCount > targetIndexCount && prune.nextError <= errorLimit) {
      const cutoff = f(prune.nextError * 1.5) < errorLimit ? f(prune.nextError * 1.5) : errorLimit;
      let maxError = 0;
      for (const error of componentErrors) if (error > maxError && error <= cutoff) maxError = error;

      const count = this.pruneComponents(resultCount, components, componentErrors, cutoff, prune);
      if (count === resultCount && !isNextErrorStale) break;
      isNextErrorStale = false;
      resultCount = count;
      errors.result = errors.result < maxError ? maxError : errors.result;
      errors.vertex = errors.vertex < maxError ? maxError : errors.vertex;
    }

    const indices = result.slice(0, resultCount);
    if (this.sparseRemap) for (let i = 0; i < resultCount; i++) indices[i] = this.sparseRemap[indices[i]!]!;
    return { indices, error: f(f(Math.sqrt(errors.result)) * errorScale) };
  }

  /** Used vertices in first-use order; rewrites `result` to them (simplifier.cpp:242). */
  private buildSparseRemap(vertexCount: number): Uint32Array {
    const { result } = this;
    const seen = new Uint8Array(vertexCount);
    let unique = 0;
    for (const index of result) {
      unique += seen[index] ? 0 : 1;
      seen[index] = 1;
    }
    const remap = new Uint32Array(unique);
    const reverse = new Uint32Array(hashBuckets(unique)).fill(NONE);
    let offset = 0;
    for (let i = 0; i < result.length; i++) {
      const index = result[i]!;
      const slot = hashLookup(
        reverse,
        (id) => Math.imul(id, 0x5bd1e995) >>> 0,
        (item, key) => remap[item] === key,
        index
      );
      if (reverse[slot] === NONE) {
        remap[offset] = index;
        reverse[slot] = offset++;
      }
      result[i] = reverse[slot]!;
    }
    return remap;
  }

  /** `updateEdgeAdjacency` (simplifier.cpp:52) over the first `indexCount` indices of `result`. */
  private updateEdgeAdjacency(indexCount: number, remap: Uint32Array | null): void {
    const { offsets, next, prev, result, vertexCount } = this;
    offsets.fill(0);
    for (let i = 0; i < indexCount; i++) {
      const v = remap ? remap[result[i]!]! : result[i]!;
      offsets[v + 1]!++;
    }
    let offset = 0;
    for (let i = 0; i < vertexCount; i++) {
      const count = offsets[i + 1]!;
      offsets[i + 1] = offset;
      offset += count;
    }
    for (let i = 0; i < indexCount; i += 3) {
      let [a, b, c] = [result[i]!, result[i + 1]!, result[i + 2]!];
      if (remap) [a, b, c] = [remap[a]!, remap[b]!, remap[c]!];
      const corners = [a, b, c];
      for (let e = 0; e < 3; e++) {
        const v = corners[e]!;
        const at = offsets[v + 1]!++;
        next[at] = corners[(e + 1) % 3]!;
        prev[at] = corners[(e + 2) % 3]!;
      }
    }
    offsets[0] = 0;
  }

  private edgeCount(v: number): number {
    return this.offsets[v + 1]! - this.offsets[v]!;
  }

  /** `hasEdge` (simplifier.cpp:333). */
  private hasEdge(a: number, b: number): boolean {
    const start = this.offsets[a]!;
    const end = this.offsets[a + 1]!;
    for (let i = start; i < end; i++) if (this.next[i] === b) return true;
    return false;
  }

  /** Maps each vertex to the first with its position, and builds the wedge loops (simplifier.cpp:201). */
  private buildPositionRemap(sourcePositions: Float32Array): void {
    const { remap, wedge, vertexCount, sparseRemap } = this;
    const bits = new Uint32Array(sourcePositions.buffer, sourcePositions.byteOffset, sourcePositions.length);
    const at = (index: number) => (sparseRemap ? sparseRemap[index]! : index) * 3;
    const table = new Uint32Array(hashBuckets(vertexCount)).fill(NONE);
    const hash = (index: number) => {
      const p = at(index);
      return (
        (Math.imul(scrambled(bits[p]!), 73856093) ^
          Math.imul(scrambled(bits[p + 1]!), 19349663) ^
          Math.imul(scrambled(bits[p + 2]!), 83492791)) >>>
        0
      );
    };
    const equal = (lhs: number, rhs: number) => {
      const [l, r] = [at(lhs), at(rhs)];
      return (
        sourcePositions[l] === sourcePositions[r] &&
        sourcePositions[l + 1] === sourcePositions[r + 1] &&
        sourcePositions[l + 2] === sourcePositions[r + 2]
      );
    };
    for (let i = 0; i < vertexCount; i++) {
      const slot = hashLookup(table, hash, equal, i);
      if (table[slot] === NONE) table[slot] = i;
      remap[i] = table[slot]!;
    }
    for (let i = 0; i < vertexCount; i++) wedge[i] = i;
    for (let i = 0; i < vertexCount; i++) {
      if (remap[i] === i) continue;
      const r = remap[i]!;
      wedge[i] = wedge[r]!;
      wedge[r] = i;
    }
  }

  /** `classifyVertices` (simplifier.cpp:364) with no vertex lock and no permissive option. */
  private classifyVertices(): void {
    const { kind, loop, loopback, remap, wedge, vertexCount, next, offsets } = this;
    loop.fill(NONE);
    loopback.fill(NONE);
    const openinc = loopback;
    const openout = loop;
    for (let vertex = 0; vertex < vertexCount; vertex++) {
      for (let j = offsets[vertex]!; j < offsets[vertex + 1]!; j++) {
        const target = next[j]!;
        if (target === vertex) {
          openinc[vertex] = openout[vertex] = vertex;
        } else if (!this.hasEdge(target, vertex)) {
          openinc[target] = openinc[target] === NONE ? vertex : target;
          openout[vertex] = openout[vertex] === NONE ? target : vertex;
        }
      }
    }

    for (let i = 0; i < vertexCount; i++) {
      if (remap[i] !== i) {
        kind[i] = kind[remap[i]!]!;
        continue;
      }
      if (wedge[i] === i) {
        const [openi, openo] = [openinc[i]!, openout[i]!];
        if (openi === NONE && openo === NONE) kind[i] = KIND_MANIFOLD;
        else if (openi !== NONE && openo !== NONE && remap[openi] === remap[openo] && openi !== i)
          kind[i] = KIND_SEAM;
        else if (openi !== i && openo !== i) kind[i] = KIND_BORDER;
        else kind[i] = KIND_LOCKED;
      } else if (wedge[wedge[i]!] === i) {
        const w = wedge[i]!;
        const [openiv, openov, openiw, openow] = [openinc[i]!, openout[i]!, openinc[w]!, openout[w]!];
        const isOpen =
          openiv !== NONE &&
          openiv !== i &&
          openov !== NONE &&
          openov !== i &&
          openiw !== NONE &&
          openiw !== w &&
          openow !== NONE &&
          openow !== w;
        kind[i] =
          isOpen &&
          remap[openiv] === remap[openow] &&
          remap[openov] === remap[openiw] &&
          remap[openiv] !== remap[openov]
            ? KIND_SEAM
            : KIND_LOCKED;
      } else {
        kind[i] = KIND_LOCKED;
      }
    }

    if (this.options & SIMPLIFY_LOCK_BORDER)
      for (let i = 0; i < vertexCount; i++) if (kind[i] === KIND_BORDER) kind[i] = KIND_LOCKED;
  }

  /** `rescalePositions` (simplifier.cpp:549): positions into the unit box, returning the extent. */
  private rescalePositions(sourcePositions: Float32Array): number {
    const { positions, vertexCount, sparseRemap } = this;
    const { extent, min } = extentOf(sourcePositions, vertexCount, sparseRemap);
    const scale = extent === 0 ? 0 : f(1 / extent);
    for (let i = 0; i < vertexCount; i++) {
      const ri = sparseRemap ? sparseRemap[i]! : i;
      for (let j = 0; j < 3; j++) positions[i * 3 + j] = f(f(sourcePositions[ri * 3 + j]! - min[j]!) * scale);
    }
    return extent;
  }

  /** `fillFaceQuadrics` (simplifier.cpp:1057) with no volume gradients. */
  private fillFaceQuadrics(): void {
    const { result, positions, remap, vertexQuadrics } = this;
    for (let i = 0; i < result.length; i += 3) {
      const [i0, i1, i2] = [result[i]!, result[i + 1]!, result[i + 2]!];
      fromTriangle(scratchQuadric, positions, i0, i1, i2, 1);
      for (const v of [i0, i1, i2]) add(vertexQuadrics, remap[v]! * QUADRIC, scratchQuadric, 0, QUADRIC);
    }
  }

  /** `fillVertexQuadrics` (simplifier.cpp:1084). */
  private fillVertexQuadrics(): void {
    const { vertexQuadrics, positions, remap, vertexCount } = this;
    const factor = this.options & SIMPLIFY_REGULARIZE ? f(1e-1) : f(1e-7);
    for (let i = 0; i < vertexCount; i++) {
      if (remap[i] !== i) continue;
      fromPoint(scratchQuadric, positions, i * 3, f(vertexQuadrics[i * QUADRIC + W]! * factor));
      add(vertexQuadrics, i * QUADRIC, scratchQuadric, 0, QUADRIC);
    }
  }

  /** `fillEdgeQuadrics` (simplifier.cpp:1104). */
  private fillEdgeQuadrics(): void {
    const { result, positions, remap, kind, loop, loopback, vertexQuadrics } = this;
    const isOnLoop = (k: number) => k === KIND_BORDER || k === KIND_SEAM;
    for (let i = 0; i < result.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const i0 = result[i + e]!;
        const i1 = result[i + ((e + 1) % 3)]!;
        const [k0, k1] = [kind[i0]!, kind[i1]!];
        if (!isOnLoop(k0) && !isOnLoop(k1)) continue;
        if (isOnLoop(k0) && loop[i0] !== i1) continue;
        if (isOnLoop(k1) && loopback[i1] !== i0) continue;

        const i2 = result[i + ((e + 2) % 3)]!;
        const edgeWeight = k0 === KIND_BORDER || k1 === KIND_BORDER ? 10 : 0.5;
        fromTriangleEdge(scratchQuadric, positions, i0, i1, i2, edgeWeight);
        fromTriangle(scratchTriangle, positions, i0, i1, i2, edgeWeight);
        scratchTriangle[W] = 0;
        add(scratchQuadric, 0, scratchTriangle, 0, QUADRIC);
        add(vertexQuadrics, remap[i0]! * QUADRIC, scratchQuadric, 0, QUADRIC);
        add(vertexQuadrics, remap[i1]! * QUADRIC, scratchQuadric, 0, QUADRIC);
      }
    }
  }

  /** `fillAttributeQuadrics` (simplifier.cpp:1155). */
  private fillAttributeQuadrics(): void {
    const { result, positions, attributes, attributeCount, attributeQuadrics, attributeGradients } = this;
    const gradients = new Float32Array(attributeCount * GRAD);
    for (let i = 0; i < result.length; i += 3) {
      const [i0, i1, i2] = [result[i]!, result[i + 1]!, result[i + 2]!];
      fromAttributes(scratchQuadric, gradients, positions, attributes, attributeCount, i0, i1, i2);
      for (const v of [i0, i1, i2]) {
        add(attributeQuadrics, v * QUADRIC, scratchQuadric, 0, QUADRIC);
        add(attributeGradients, v * attributeCount * GRAD, gradients, 0, attributeCount * GRAD);
      }
    }
  }

  /** `hasTriangleFlips` (simplifier.cpp:1196). */
  private hasTriangleFlips(collapseRemap: Uint32Array, i0: number, i1: number): boolean {
    for (let i = this.offsets[i0]!; i < this.offsets[i0 + 1]!; i++) {
      const a = collapseRemap[this.next[i]!]!;
      const b = collapseRemap[this.prev[i]!]!;
      if (a === i1 || b === i1 || a === b) continue;
      if (hasTriangleFlip(this.positions, a, b, i0, i1)) return true;
    }
    return false;
  }

  /** `boundEdgeCollapses` (simplifier.cpp:1288). */
  private boundEdgeCollapses(): number {
    let dualCount = 0;
    for (let i = 0; i < this.vertexCount; i++) {
      const k = this.kind[i];
      dualCount += k === KIND_MANIFOLD || k === KIND_SEAM ? this.edgeCount(i) : 0;
    }
    return this.result.length - Math.floor(dualCount / 2) + 3;
  }

  /** `pickEdgeCollapses` (simplifier.cpp:1306). */
  private pickEdgeCollapses(collapses: Collapses, capacity: number, indexCount: number): void {
    const { result, remap, kind, loop, loopback } = this;
    let count = 0;
    for (let i = 0; i < indexCount; i += 3) {
      if (count + 3 > capacity) break;
      for (let e = 0; e < 3; e++) {
        const i0 = result[i + e]!;
        const i1 = result[i + ((e + 1) % 3)]!;
        if (remap[i0] === remap[i1]) continue;
        const [k0, k1] = [kind[i0]!, kind[i1]!];
        const forward = CAN_COLLAPSE[k0 * KIND_COUNT + k1]!;
        const backward = CAN_COLLAPSE[k1 * KIND_COUNT + k0]!;
        if (!(forward | backward)) continue;
        if (HAS_OPPOSITE[k0 * KIND_COUNT + k1] && remap[i1]! > remap[i0]!) continue;
        if ((k0 === KIND_BORDER || k0 === KIND_SEAM) && k1 !== KIND_MANIFOLD && loop[i0] !== i1) continue;
        if ((k1 === KIND_BORDER || k1 === KIND_SEAM) && k0 !== KIND_MANIFOLD && loopback[i1] !== i0) continue;

        const isBidirectional = (forward & backward) === 1;
        collapses.v0[count] = isBidirectional || forward ? i0 : i1;
        collapses.v1[count] = isBidirectional || forward ? i1 : i0;
        collapses.isBidirectional[count] = isBidirectional ? 1 : 0;
        count++;
      }
    }
    collapses.count = count;
  }

  /** The attribute error of moving `v` onto `target`'s position and attributes. */
  private attributeErrorOf(v: number, target: number): number {
    const { attributeQuadrics, attributeGradients, attributeCount, positions, attributes } = this;
    return attributeError(
      attributeQuadrics,
      v * QUADRIC,
      attributeGradients,
      v * attributeCount * GRAD,
      attributeCount,
      positions,
      target * 3,
      attributes,
      target * attributeCount
    );
  }

  /** The seam pair `s0 -> s1` that moves with `i0 -> i1` (simplifier.cpp:1414-1415). */
  private seamPair(i0: number, i1: number): [number, number] {
    const { wedge, loop, loopback } = this;
    const s0 = wedge[i0]!;
    const s1 = loop[i0] === i1 ? loopback[s0]! : loop[s0]!;
    return [s0, s1 !== NONE ? s1 : wedge[i1]!];
  }

  /** `rankEdgeCollapses` (simplifier.cpp:1370). */
  private rankEdgeCollapses(collapses: Collapses): void {
    const { vertexQuadrics, positions, remap, kind, attributeCount } = this;
    for (let i = 0; i < collapses.count; i++) {
      const i0 = collapses.v0[i]!;
      const i1 = collapses.v1[i]!;
      const isBidirectional = collapses.isBidirectional[i] === 1;
      let ei = quadricError(vertexQuadrics, remap[i0]! * QUADRIC, positions, i1 * 3);
      let ej = isBidirectional
        ? quadricError(vertexQuadrics, remap[i1]! * QUADRIC, positions, i0 * 3)
        : FLT_MAX;

      if (attributeCount) {
        ei = f(ei + this.attributeErrorOf(i0, i1));
        if (isBidirectional) ej = f(ej + this.attributeErrorOf(i1, i0));
        if (kind[i0] === KIND_SEAM) {
          const [s0, s1] = this.seamPair(i0, i1);
          ei = f(ei + this.attributeErrorOf(s0, s1));
          if (isBidirectional) ej = f(ej + this.attributeErrorOf(s1, s0));
        }
      }

      const isReversed = isBidirectional && ej < ei;
      collapses.v0[i] = isReversed ? i1 : i0;
      collapses.v1[i] = isReversed ? i0 : i1;
      collapses.errors[i] = ej < ei ? ej : ei;
    }
  }

  /** `performEdgeCollapses` (simplifier.cpp:1494): the collapses committed this pass. */
  private performEdgeCollapses(
    collapseRemap: Uint32Array,
    collapseLocked: Uint8Array,
    collapses: Collapses,
    order: Uint32Array,
    triangleCollapseGoal: number,
    errorLimit: number,
    errors: { result: number }
  ): number {
    const { remap, kind } = this;
    let edgeCollapses = 0;
    let triangleCollapses = 0;
    let edgeCollapseGoal = Math.floor(triangleCollapseGoal / 2);

    for (let i = 0; i < collapses.count; i++) {
      const at = order[i]!;
      const error = collapses.errors[at]!;
      if (error > errorLimit) break;
      if (triangleCollapses >= triangleCollapseGoal) break;
      const errorGoal =
        edgeCollapseGoal < collapses.count ? f(1.5 * collapses.errors[order[edgeCollapseGoal]!]!) : FLT_MAX;
      if (
        error > errorGoal &&
        error > errors.result &&
        triangleCollapses > Math.floor(triangleCollapseGoal / 6)
      )
        break;

      const i0 = collapses.v0[at]!;
      const i1 = collapses.v1[at]!;
      const [r0, r1] = [remap[i0]!, remap[i1]!];
      const collapsedKind = kind[i0];
      if (collapseLocked[r0]! | collapseLocked[r1]!) continue;
      if (this.hasTriangleFlips(collapseRemap, r0, r1)) {
        edgeCollapseGoal++;
        continue;
      }

      if (collapsedKind === KIND_SEAM) {
        const [s0, s1] = this.seamPair(i0, i1);
        collapseRemap[i0] = i1;
        collapseRemap[s0] = s1;
      } else {
        collapseRemap[i0] = i1;
      }

      collapseLocked[r0] = 1;
      collapseLocked[r1] = 1;
      triangleCollapses += collapsedKind === KIND_BORDER ? 1 : 2;
      edgeCollapses++;
      errors.result = errors.result < error ? error : errors.result;
    }
    return edgeCollapses;
  }

  /** `updateQuadrics` (simplifier.cpp:1634) with no volume gradients. */
  private updateQuadrics(collapseRemap: Uint32Array, errors: { vertex: number }): void {
    const { remap, vertexQuadrics, attributeQuadrics, attributeGradients, attributeCount, positions } = this;
    for (let i0 = 0; i0 < this.vertexCount; i0++) {
      if (collapseRemap[i0] === i0) continue;
      const i1 = collapseRemap[i0]!;
      const [r0, r1] = [remap[i0]!, remap[i1]!];
      if (i0 === r0) add(vertexQuadrics, r1 * QUADRIC, vertexQuadrics, r0 * QUADRIC, QUADRIC);
      if (!attributeCount) continue;
      add(attributeQuadrics, i1 * QUADRIC, attributeQuadrics, i0 * QUADRIC, QUADRIC);
      const stride = attributeCount * GRAD;
      add(attributeGradients, i1 * stride, attributeGradients, i0 * stride, stride);
      if (i0 === r0) {
        const distanceError = quadricError(vertexQuadrics, r0 * QUADRIC, positions, r1 * 3);
        errors.vertex = errors.vertex < distanceError ? distanceError : errors.vertex;
      }
    }
  }

  /** `remapIndexBuffer` (simplifier.cpp:1807): drops triangles the collapses made degenerate. */
  private remapIndexBuffer(indexCount: number, collapseRemap: Uint32Array): number {
    const { result, remap } = this;
    let write = 0;
    for (let i = 0; i < indexCount; i += 3) {
      const v0 = collapseRemap[result[i]!]!;
      const v1 = collapseRemap[result[i + 1]!]!;
      const v2 = collapseRemap[result[i + 2]!]!;
      const [r0, r1, r2] = [remap[v0], remap[v1], remap[v2]];
      if (r0 === r1 || r0 === r2 || r1 === r2) continue;
      result[write++] = v0;
      result[write++] = v1;
      result[write++] = v2;
    }
    return write;
  }

  /** `remapEdgeLoops` (simplifier.cpp:1841). */
  private remapEdgeLoops(loop: Uint32Array, collapseRemap: Uint32Array): void {
    for (let i = 0; i < this.vertexCount; i++) {
      if (loop[i] === NONE) continue;
      const l = loop[i]!;
      const r = collapseRemap[l]!;
      if (i === r) loop[i] = loop[l] !== NONE ? collapseRemap[loop[l]!]! : NONE;
      else loop[i] = r;
    }
  }

  /** `buildComponents` (simplifier.cpp:1874): each vertex's connected component, numbered from 0. */
  private buildComponents(): Uint32Array {
    const { result, remap, vertexCount } = this;
    const components = new Uint32Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) components[i] = i;
    for (let i = 0; i < result.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const r0 = follow(components, remap[result[i + e]!]!);
        const r1 = follow(components, remap[result[i + ((e + 1) % 3)]!]!);
        if (r0 !== r1) components[r0 < r1 ? r1 : r0] = r0 < r1 ? r0 : r1;
      }
    }
    for (let i = 0; i < vertexCount; i++) if (remap[i] === i) components[i] = follow(components, i);
    let nextComponent = 0;
    for (let i = 0; i < vertexCount; i++) {
      if (remap[i] === i) {
        const root = components[i]!;
        components[i] = root === i ? nextComponent++ : components[root]!;
      } else {
        components[i] = components[remap[i]!]!;
      }
    }
    return components.subarray(0, vertexCount);
  }

  /** `measureComponents` (simplifier.cpp:1930): each component's squared bounding radius about its mean. */
  private measureComponents(components: Uint32Array): Float32Array {
    const { positions, vertexCount } = this;
    let count = 0;
    for (const component of components) count = Math.max(count, component + 1);
    const spheres = new Float32Array(count * 4);
    for (let i = 0; i < vertexCount; i++) {
      const c = components[i]!;
      spheres[c * 4] = spheres[c * 4]! + positions[i * 3]!;
      spheres[c * 4 + 1] = spheres[c * 4 + 1]! + positions[i * 3 + 1]!;
      spheres[c * 4 + 2] = spheres[c * 4 + 2]! + positions[i * 3 + 2]!;
      spheres[c * 4 + 3] = spheres[c * 4 + 3]! + 1;
    }
    for (let i = 0; i < count; i++) {
      const w = spheres[i * 4 + 3]!;
      const iw = w === 0 ? 0 : f(1 / w);
      for (let j = 0; j < 3; j++) spheres[i * 4 + j] = f(spheres[i * 4 + j]! * iw);
      spheres[i * 4 + 3] = 0;
    }
    for (let i = 0; i < vertexCount; i++) {
      const c = components[i]!;
      const dx = f(positions[i * 3]! - spheres[c * 4]!);
      const dy = f(positions[i * 3 + 1]! - spheres[c * 4 + 1]!);
      const dz = f(positions[i * 3 + 2]! - spheres[c * 4 + 2]!);
      const r = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
      spheres[c * 4 + 3] = spheres[c * 4 + 3]! < r ? r : spheres[c * 4 + 3]!;
    }
    return Float32Array.from({ length: count }, (_, i) => spheres[i * 4 + 3]!);
  }

  /** Drops components within `cutoff` and updates the next error (simplifier.cpp:1985). */
  private pruneComponents(
    indexCount: number,
    components: Uint32Array,
    componentErrors: Float32Array,
    cutoff: number,
    prune: { nextError: number }
  ): number {
    const { result } = this;
    let write = 0;
    let minError = FLT_MAX;
    for (let i = 0; i < indexCount; i += 3) {
      const error = componentErrors[components[result[i]!]!]!;
      if (error <= cutoff) continue;
      minError = minError > error ? error : minError;
      result[write++] = result[i]!;
      result[write++] = result[i + 1]!;
      result[write++] = result[i + 2]!;
    }
    prune.nextError = minError;
    return write;
  }
}

/** Scratch quadrics, written and read inside one fill call. */
const scratchQuadric = new Float32Array(QUADRIC);
const scratchTriangle = new Float32Array(QUADRIC);

/** The candidate collapses of one pass: `Collapse` (simplifier.cpp:687) as columns. */
interface Collapses {
  v0: Uint32Array;
  v1: Uint32Array;
  isBidirectional: Uint8Array;
  errors: Float32Array;
  count: number;
}

/** `follow` (simplifier.cpp:1862): union-find root, halving the path. */
function follow(parents: Uint32Array, start: number): number {
  let index = start;
  while (index !== parents[index]) {
    const parent = parents[index]!;
    parents[index] = parents[parent]!;
    index = parent;
  }
  return index;
}

/** The 12 high bits of an error (8 of exponent, 4 of mantissa) sort a collapse (simplifier.cpp:1450-1452). */
const SORT_BITS = 12;
const SORT_BINS = 2048 + 512;

/** `sortEdgeCollapses` (simplifier.cpp:1448): a stable counting sort on the error's high bits. */
function sortEdgeCollapses(order: Uint32Array, collapses: Collapses): void {
  const bits = new Uint32Array(collapses.errors.buffer, 0, collapses.count);
  const histogram = new Uint32Array(SORT_BINS);
  const keyOf = (error: number) => Math.min(((error << 1) >>> 0) >>> (32 - SORT_BITS), SORT_BINS - 1);
  for (let i = 0; i < collapses.count; i++) histogram[keyOf(bits[i]!)]!++;
  let sum = 0;
  for (let i = 0; i < SORT_BINS; i++) {
    const count = histogram[i]!;
    histogram[i] = sum;
    sum += count;
  }
  for (let i = 0; i < collapses.count; i++) order[histogram[keyOf(bits[i]!)]!++] = i;
}
