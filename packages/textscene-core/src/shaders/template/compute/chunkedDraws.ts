import type * as THREE from 'three';
import { drawComputeReading, type PassValues } from './drawCompute.js';
import type { ComputeDraw } from './emitComputePass.js';

/** Counts the invocations a chunk is about to draw, and throws to stop the run before it. */
export type DrawSpend = (invocations: number) => void;

/** A draw has no abort, so a larger one is split: a 4096 by 4096 image is one chunk. */
const DRAWN_PER_CHUNK = 2 ** 24;

/**
 * Draws `draw` as `drawComputeReading` does, in chunks of at most `DRAWN_PER_CHUNK` invocations.
 * @perFrame
 */
export function drawInChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  target: THREE.WebGLRenderTarget,
  layer: number,
  mip: number,
  spend: DrawSpend | undefined
): void {
  if ((draw.mesh as unknown as THREE.Points).isPoints)
    return drawPointChunks(gl, draw, sources, target, layer, mip, spend);
  drawRowChunks(gl, draw, sources, target, layer, mip, spend);
}

/** Each chunk is a range of points: gl_VertexID counts from the range's first. */
function drawPointChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  target: THREE.WebGLRenderTarget,
  layer: number,
  mip: number,
  spend: DrawSpend | undefined
): void {
  const geometry = draw.mesh.geometry;
  const { count } = geometry.drawRange;
  try {
    for (let first = 0; first < count; first += DRAWN_PER_CHUNK) {
      const drawn = Math.min(DRAWN_PER_CHUNK, count - first);
      spend?.(drawn);
      geometry.setDrawRange(first, drawn);
      drawComputeReading(gl, draw, sources, target, layer, mip);
    }
  } finally {
    geometry.setDrawRange(0, count);
  }
}

/** Each chunk is a band of the target's rows, which the scissor keeps the draw to, in the mip's texels. */
function drawRowChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  target: THREE.WebGLRenderTarget,
  layer: number,
  mip: number,
  spend: DrawSpend | undefined
): void {
  const width = Math.max(1, target.width >> mip);
  const height = Math.max(1, target.height >> mip);
  const rows = Math.max(1, Math.floor(DRAWN_PER_CHUNK / width));
  if (rows >= height) {
    spend?.(width * height);
    return drawComputeReading(gl, draw, sources, target, layer, mip);
  }
  const { x, y, z, w } = target.scissor;
  const wasScissored = target.scissorTest;
  try {
    target.scissorTest = true;
    for (let row = 0; row < height; row += rows) {
      const band = Math.min(rows, height - row);
      spend?.(width * band);
      target.scissor.set(0, row, width, band);
      drawComputeReading(gl, draw, sources, target, layer, mip);
    }
  } finally {
    target.scissorTest = wasScissored;
    target.scissor.set(x, y, z, w);
  }
}
