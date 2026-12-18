import type { Projection } from '../cameraProjection';

const FLT_MAX = Math.fround(3.4028234663852886e38);
const FLT_MIN = Math.fround(1.1754943508222875e-38);

/** A box that needs more samples is shown (renderer_scene_occlusion_cull.h:115). */
const MAX_SAMPLES = 512;

/** renderer_scene_occlusion_cull.h:185 */
const JITTER_TIMEOUT_FRAMES = 9;

export interface OcclusionView {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  /** Column-major. */
  readonly inverseTransform: Projection;
  readonly projection: Projection;
  readonly near: number;
  readonly isOrthogonal: boolean;
}

/** The frame after which an instance last seen may hide again, or 0 for none. */
export interface OcclusionTimeout {
  occlusionTimeout: number;
}

/** Scratch of one `isOccluded` call: three renders one view at a time. */
const viewPoint = new Float64Array(3);
const projected = new Float64Array(2);
/** Minimum x and y, then maximum. */
const rect = new Float64Array(4);

export class HzBuffer {
  /** Width and height, the full buffer first. */
  sizes: [number, number][] = [];
  /** Row 0 at the bottom of the view. */
  mips: Float32Array[] = [];
  /** `rendering/occlusion_culling/jitter_projection` */
  isJittered = false;
  private occlusionFrame = 0;

  /** renderer_scene_occlusion_cull.cpp:56 */
  resize(width: number, height: number): void {
    if (width === 0 && height === 0) {
      this.sizes = [];
      this.mips = [];
      return;
    }
    const [first] = this.sizes;
    if (first && first[0] === width && first[1] === height) return;
    const sizes: [number, number][] = [];
    for (let [w, h] = [width, height]; ;) {
      sizes.push([w, h]);
      if (w === 1 && h === 1) break;
      [w, h] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    }
    const data = new Float32Array(sizes.reduce((total, [w, h]) => total + w * h, 0)).fill(FLT_MAX);
    let offset = 0;
    this.mips = sizes.map(([w, h]) => data.subarray(offset, (offset += w * h)));
    this.sizes = sizes;
  }

  get isEmpty(): boolean {
    return this.sizes.length === 0;
  }

  /**
   * renderer_scene_occlusion_cull.cpp:112. The timeouts count `frame`.
   * @perFrame
   */
  updateMips(frame: number): void {
    this.occlusionFrame = frame;
    const { mips, sizes } = this;
    for (let mip = 1; mip < mips.length; mip++) {
      const prevW = sizes[mip - 1]![0];
      const prevH = sizes[mip - 1]![1];
      const w = sizes[mip]![0];
      const h = sizes[mip]![1];
      const prev = mips[mip - 1]!;
      const spanX = prevW % 2 !== 0 ? 3 : 2;
      const spanY = prevH % 2 !== 0 ? 3 : 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let maxDepth = 0;
          for (let yy = 0; yy < spanY; yy++) {
            const row = Math.min(prevH - 1, y * 2 + yy) * prevW;
            for (let xx = 0; xx < spanX; xx++) {
              const depth = prev[row + Math.min(prevW - 1, x * 2 + xx)]!;
              if (depth > maxDepth) maxDepth = depth;
            }
          }
          mips[mip]![y * w + x] = maxDepth;
        }
      }
    }
  }

  /**
   * With the jitter, a box stays shown 9 frames after it was last seen (renderer_scene_occlusion_cull.h:172).
   * @perFrame
   */
  isOccludedAfterTimeout(bounds: ArrayLike<number>, view: OcclusionView, timeout: OcclusionTimeout): boolean {
    const isOccluded = this.isOccluded(bounds, view);
    if (!this.isJittered) return isOccluded;
    if (!isOccluded) timeout.occlusionTimeout = this.occlusionFrame + JITTER_TIMEOUT_FRAMES;
    else if (timeout.occlusionTimeout && this.occlusionFrame >= timeout.occlusionTimeout)
      timeout.occlusionTimeout = 0;
    return isOccluded && !timeout.occlusionTimeout;
  }

  /**
   * `bounds` is the box's minimum then its maximum (renderer_scene_occlusion_cull.h:56).
   * @perFrame
   */
  isOccluded(bounds: ArrayLike<number>, view: OcclusionView): boolean {
    if (this.isEmpty) return false;
    const { position } = view;
    const closestX = Math.min(Math.max(position.x, bounds[0]!), bounds[3]!);
    const closestY = Math.min(Math.max(position.y, bounds[1]!), bounds[4]!);
    const closestZ = Math.min(Math.max(position.z, bounds[2]!), bounds[5]!);
    if (closestX === position.x && closestY === position.y && closestZ === position.z) return false;
    transformPoint(view.inverseTransform, closestX, closestY, closestZ);
    if (viewPoint[2]! > -view.near) return false;
    const dx = closestX - position.x;
    const dy = closestY - position.y;
    const dz = closestZ - position.z;
    const distance = Math.fround(Math.sqrt(dx * dx + dy * dy + dz * dz));
    return this.isBehindDepth(screenRect(bounds, view, distance));
  }

  /**
   * Hidden at the first mip, coarse to fine, whose covered pixels are all nearer than `minDepth`.
   * @perFrame
   */
  private isBehindDepth(minDepth: number): boolean {
    const { sizes, mips } = this;
    const size = Math.max((rect[2]! - rect[0]!) * sizes[0]![0], (rect[3]! - rect[1]!) * sizes[0]![1]);
    let sampleCount = 0;
    for (let lod = clamp(Math.ceil(Math.log2(size)), 0, mips.length - 1); lod >= 0; lod--) {
      const w = sizes[lod]![0];
      const h = sizes[lod]![1];
      const minX = clamp(rect[0]! * w - 1, 0, w - 1);
      const maxX = clamp(rect[2]! * w + 1, 0, w - 1);
      const minY = clamp(rect[1]! * h - 1, 0, h - 1);
      const maxY = clamp(rect[3]! * h + 1, 0, h - 1);
      sampleCount += (maxX - minX + 1) * (maxY - minY + 1);
      if (sampleCount > MAX_SAMPLES) return false;
      if (isNearerEverywhere(mips[lod]!, w, minX, maxX, minY, maxY, minDepth)) return true;
    }
    return false;
  }
}

/**
 * Writes `rect`, the whole screen for a corner behind the camera; returns the nearest depth.
 * @perFrame
 */
function screenRect(bounds: ArrayLike<number>, view: OcclusionView, distance: number): number {
  let minDepth = distance;
  rect[0] = FLT_MAX;
  rect[1] = FLT_MAX;
  rect[2] = FLT_MIN;
  rect[3] = FLT_MIN;
  for (let j = 0; j < 8; j++) {
    transformPoint(
      view.inverseTransform,
      bounds[j & 4 ? 0 : 3]!,
      bounds[j & 2 ? 1 : 4]!,
      bounds[j & 1 ? 2 : 5]!
    );
    if (view.isOrthogonal) minDepth = Math.min(minDepth, -viewPoint[2]!);
    if (-viewPoint[2]! < 0) {
      rect[0] = 0;
      rect[1] = 0;
      rect[2] = 1;
      rect[3] = 1;
      break;
    }
    projectXy(view.projection);
    rect[0] = Math.min(rect[0]!, projected[0]! * 0.5 + 0.5);
    rect[1] = Math.min(rect[1]!, projected[1]! * 0.5 + 0.5);
    rect[2] = Math.max(rect[2]!, projected[0]! * 0.5 + 0.5);
    rect[3] = Math.max(rect[3]!, projected[1]! * 0.5 + 0.5);
  }
  rect[0] = Math.max(rect[0]!, 0);
  rect[1] = Math.max(rect[1]!, 0);
  rect[2] = Math.min(rect[2]!, 1);
  rect[3] = Math.min(rect[3]!, 1);
  return minDepth;
}

function isNearerEverywhere(
  mip: Float32Array,
  width: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minDepth: number
): boolean {
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) if (mip[y * width + x]! > minDepth) return false;
  }
  return true;
}

/** `CLAMP` into an int, which truncates. */
function clamp(value: number, low: number, high: number): number {
  return Math.trunc(value < low ? low : value > high ? high : value);
}

/** Into `viewPoint`, by a column-major affine matrix. */
function transformPoint(m: Projection, x: number, y: number, z: number): void {
  viewPoint[0] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
  viewPoint[1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
  viewPoint[2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
}

/** Into `projected`, x and y only (projection.h:188). */
function projectXy(p: Projection): void {
  const x = viewPoint[0]!;
  const y = viewPoint[1]!;
  const z = viewPoint[2]!;
  const w = p[3]! * x + p[7]! * y + p[11]! * z + p[15]!;
  projected[0] = (p[0]! * x + p[4]! * y + p[8]! * z + p[12]!) / w;
  projected[1] = (p[1]! * x + p[5]! * y + p[9]! * z + p[13]!) / w;
}
