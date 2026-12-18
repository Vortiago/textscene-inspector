import {
  projectionZFar,
  projectionZNear,
  isOrthogonalProjection,
  type Projection,
} from '../cameraProjection';
import type { HzBuffer } from './hzBuffer';

export interface RayTarget {
  closestHit(origin: ArrayLike<number>, direction: ArrayLike<number>, near: number, far: number): number;
}

/** rendering_server.cpp:3807 */
export const OCCLUSION_RAYS_PER_THREAD_DEFAULT = 512;

/** raycast_occlusion_cull.cpp:84 */
const FAR_MARGIN = 1.05;

/** raycast_occlusion_cull.cpp:544, in pixels. */
const JITTER_PATTERN: readonly (readonly [number, number])[] = [
  [0, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
  [-0.5, -0.5],
  [0.5, -0.5],
  [-0.5, 0.5],
  [0.5, 0.5],
];

/** Samples a pixel at 0, 1/3 and 2/3 over the pattern (raycast_occlusion_cull.cpp:580). */
const JITTER_SCALE = 0.66;

/** From one pixel per 32x32 of the viewport to one per 2x2 (renderer_viewport.cpp:302). */
export function occlusionBufferSize(
  width: number,
  height: number,
  raysPerThread: number,
  threadCount: number
): [number, number] {
  const aspect = width / height;
  const viewportSize = width * height;
  const low = Math.trunc(viewportSize / (32 * 32));
  const high = Math.trunc(viewportSize / (2 * 2));
  const rays = raysPerThread * threadCount;
  const maxSize = rays < low ? low : rays > high ? high : rays;
  const bufferHeight = Math.fround(Math.sqrt(maxSize / aspect));
  return [Math.trunc(bufferHeight * aspect), Math.trunc(bufferHeight)];
}

/**
 * Along `axis`, 0 for x and 1 for y (raycast_occlusion_cull.cpp:537).
 * @perFrame
 */
export function occlusionJitter(frame: number, axis: number, nearSize: number, bufferSize: number): number {
  return (
    ((JITTER_PATTERN[frame % JITTER_PATTERN.length]![axis]! * nearSize * 0.5) / bufferSize) * JITTER_SCALE
  );
}

/**
 * Into `nearRect` (raycast_occlusion_cull.cpp:588).
 * @perFrame
 */
function writeNearPlaneRect(p: Projection): void {
  const w = -projectionZNear(p) * p[11]! + p[15]!;
  const halfX = w / p[0]!;
  const halfY = w / p[5]!;
  nearRect[0] = -halfX * (p[12]! * p[15]! + p[8]! * p[11]! + 1);
  nearRect[1] = -halfY * (p[13]! * p[15]! + p[9]! * p[11]! + 1);
  nearRect[2] = 2 * halfX;
  nearRect[3] = 2 * halfY;
}

/** Scratch of one cast: three renders one view at a time. */
const origin = new Float64Array(3);
const direction = new Float64Array(3);
/** Left, bottom, width and height, in view space. */
const nearRect = new Float64Array(4);

/**
 * raycast_occlusion_cull.cpp:595. `cameraWorld` is column-major.
 * @perFrame
 */
export function castOcclusionBuffer(
  buffer: HzBuffer,
  target: RayTarget | null,
  cameraWorld: Projection,
  projection: Projection,
  frame: number
): void {
  // A viewport under 4 pixels sizes no buffer (raycast_occlusion_cull.cpp:601).
  if (buffer.isEmpty) return;
  const width = buffer.sizes[0]![0];
  const height = buffer.sizes[0]![1];
  writeNearPlaneRect(projection);
  const jitterX = buffer.isJittered ? occlusionJitter(frame, 0, nearRect[2]!, width) : 0;
  const jitterY = buffer.isJittered ? occlusionJitter(frame, 1, nearRect[3]!, height) : 0;
  const near = projectionZNear(projection);
  const far = projectionZFar(projection) * FAR_MARGIN;
  const isOrthogonal = isOrthogonalProjection(projection);
  const depths = buffer.mips[0]!;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = nearRect[0]! + jitterX + ((x + 0.5) / width) * nearRect[2]!;
      const py = nearRect[1]! + jitterY + ((y + 0.5) / height) * nearRect[3]!;
      const tNear = isOrthogonal
        ? writeParallelRay(cameraWorld, px, py, near)
        : writePerspectiveRay(cameraWorld, px, py, near);
      depths[y * width + x] = target ? target.closestHit(origin, direction, tNear, far) : Math.fround(far);
    }
  }
  buffer.updateMips(frame);
}

/**
 * raycast_occlusion_cull.cpp:122
 * @perFrame
 */
function writeParallelRay(m: Projection, px: number, py: number, near: number): number {
  for (let axis = 0; axis < 3; axis++) {
    direction[axis] = -m[8 + axis]!;
    origin[axis] = m[axis]! * px + m[4 + axis]! * py + m[12 + axis]!;
  }
  return near;
}

/**
 * raycast_occlusion_cull.cpp:128
 * @perFrame
 */
function writePerspectiveRay(m: Projection, px: number, py: number, near: number): number {
  let lengthSquared = 0;
  for (let axis = 0; axis < 3; axis++) {
    origin[axis] = m[12 + axis]!;
    direction[axis] = m[axis]! * px + m[4 + axis]! * py - m[8 + axis]! * near;
    lengthSquared += direction[axis]! * direction[axis]!;
  }
  const length = Math.sqrt(lengthSquared);
  let alongForward = 0;
  for (let axis = 0; axis < 3; axis++) {
    direction[axis] = direction[axis]! / length;
    alongForward -= direction[axis]! * m[8 + axis]!;
  }
  return near / alongForward;
}
