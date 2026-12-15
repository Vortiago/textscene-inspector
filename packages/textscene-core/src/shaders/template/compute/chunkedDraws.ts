import type * as THREE from 'three';
import { drawComputeReading, type PassValues } from './drawCompute.js';
import type { ComputeDraw } from './emitComputePass.js';

/** Counts the invocations a chunk is about to draw, and throws to stop the run before it. */
export type DrawSpend = (invocations: number) => void;

/** Where a draw lands: a layer and level of a target, and the band of its rows a fragment draw covers. */
export interface DrawnRegion {
  target: THREE.WebGLRenderTarget;
  layer: number;
  mip: number;
  firstRow: number;
  /** Infinity for every row from `firstRow`. */
  rowCount: number;
}

/** A draw has no abort, so a larger one is split: a 4096 by 4096 image is one chunk. */
const DRAWN_PER_CHUNK = 2 ** 24;

/**
 * Draws `draw` into `region` as `drawComputeReading` does, in chunks of at most `DRAWN_PER_CHUNK` points.
 * @perFrame
 */
export function drawInChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  region: DrawnRegion,
  spend: DrawSpend | undefined
): void {
  if ((draw.mesh as unknown as THREE.Points).isPoints)
    return drawPointChunks(gl, draw, sources, region, spend);
  drawRowChunks(gl, draw, sources, region, spend);
}

/** Each chunk is a range of the draw's range of points: gl_VertexID counts from the chunk's first. */
function drawPointChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  { target, layer, mip }: DrawnRegion,
  spend: DrawSpend | undefined
): void {
  const geometry = draw.mesh.geometry;
  const { start, count } = geometry.drawRange;
  try {
    for (let drawnFrom = 0; drawnFrom < count; drawnFrom += DRAWN_PER_CHUNK) {
      const drawn = Math.min(DRAWN_PER_CHUNK, count - drawnFrom);
      spend?.(drawn);
      geometry.setDrawRange(start + drawnFrom, drawn);
      drawComputeReading(gl, draw, sources, target, layer, mip);
    }
  } finally {
    geometry.setDrawRange(start, count);
  }
}

/** Each chunk is a band of the region's rows, which the scissor keeps the draw to, in the mip's texels. */
function drawRowChunks(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  sources: readonly PassValues[],
  { target, layer, mip, firstRow, rowCount }: DrawnRegion,
  spend: DrawSpend | undefined
): void {
  const width = Math.max(1, target.width >> mip);
  const height = Math.max(1, target.height >> mip);
  const lastRow = Math.min(height, firstRow + rowCount);
  if (firstRow === 0 && lastRow === height && width * height <= DRAWN_PER_CHUNK) {
    spend?.(width * height);
    return drawComputeReading(gl, draw, sources, target, layer, mip);
  }
  const rows = Math.max(1, Math.floor(DRAWN_PER_CHUNK / width));
  const { x, y, z, w } = target.scissor;
  const wasScissored = target.scissorTest;
  try {
    target.scissorTest = true;
    for (let row = firstRow; row < lastRow; row += rows) {
      const band = Math.min(rows, lastRow - row);
      spend?.(width * band);
      target.scissor.set(0, row, width, band);
      drawComputeReading(gl, draw, sources, target, layer, mip);
    }
  } finally {
    target.scissorTest = wasScissored;
    target.scissor.set(x, y, z, w);
  }
}
