import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ComputeDraw } from './emitComputePass.js';
import type { DrawnRegion, DrawSpend } from './chunkedDraws.js';

const drawn = vi.hoisted(() => [] as string[]);

vi.mock('./drawCompute.js', () => ({
  drawComputeReading: (
    _gl: unknown,
    draw: ComputeDraw,
    _sources: unknown,
    target: THREE.WebGLRenderTarget
  ) => {
    const { start, count } = draw.mesh.geometry.drawRange;
    const { y, w } = target.scissor;
    drawn.push(target.scissorTest ? `rows ${y}+${w}` : `points ${start}+${count}`);
  },
}));

const { drawInChunks } = await import('./chunkedDraws.js');

/** A 4096 by 4096 image, the most one chunk draws. */
const DRAWN_PER_CHUNK = 2 ** 24;

const GL = {} as THREE.WebGLRenderer;

function pointDraw(count: number): ComputeDraw {
  const points = new THREE.Points(new THREE.BufferGeometry());
  points.geometry.setDrawRange(0, count);
  return { mesh: points } as unknown as ComputeDraw;
}

const fragmentDraw = () => ({ mesh: new THREE.Mesh(new THREE.BufferGeometry()) }) as unknown as ComputeDraw;

function drawsOf(
  draw: ComputeDraw,
  target: THREE.WebGLRenderTarget,
  spend?: DrawSpend,
  rows: Pick<DrawnRegion, 'firstRow' | 'rowCount'> = { firstRow: 0, rowCount: Infinity }
): string[] {
  drawn.length = 0;
  drawInChunks(GL, draw, [], { target, layer: 0, mip: 0, ...rows }, spend);
  return [...drawn];
}

describe('drawInChunks', () => {
  it('splits a point draw into ranges of at most the chunk, each from its first point', () => {
    const draw = pointDraw(DRAWN_PER_CHUNK + 5);
    expect(drawsOf(draw, new THREE.WebGLRenderTarget(1, 1))).toEqual([
      `points 0+${DRAWN_PER_CHUNK}`,
      `points ${DRAWN_PER_CHUNK}+5`,
    ]);
  });

  it('splits a point draw from the first point of its range', () => {
    const draw = pointDraw(DRAWN_PER_CHUNK + 5);
    draw.mesh.geometry.setDrawRange(100, DRAWN_PER_CHUNK + 5);
    expect(drawsOf(draw, new THREE.WebGLRenderTarget(1, 1))).toEqual([
      `points 100+${DRAWN_PER_CHUNK}`,
      `points ${100 + DRAWN_PER_CHUNK}+5`,
    ]);
  });

  it('leaves a point draw its whole range after its chunks', () => {
    const draw = pointDraw(DRAWN_PER_CHUNK * 2);
    drawsOf(draw, new THREE.WebGLRenderTarget(1, 1));
    expect(draw.mesh.geometry.drawRange).toEqual({ start: 0, count: DRAWN_PER_CHUNK * 2 });
  });

  it('splits a fragment draw into bands of rows, and clears the scissor after', () => {
    const target = new THREE.WebGLRenderTarget(8192, 4096);
    expect(drawsOf(fragmentDraw(), target)).toEqual(['rows 0+2048', 'rows 2048+2048']);
    expect(target.scissorTest).toBe(false);
  });

  it('draws only the band of rows its region names', () => {
    const target = new THREE.WebGLRenderTarget(64, 64);
    expect(drawsOf(fragmentDraw(), target, undefined, { firstRow: 8, rowCount: 16 })).toEqual(['rows 8+16']);
  });

  it('draws a target within the chunk whole', () => {
    expect(drawsOf(fragmentDraw(), new THREE.WebGLRenderTarget(4096, 4096))).toEqual(['points 0+Infinity']);
  });

  it('spends each chunk before it draws, so a refused spend stops the draw there', () => {
    let spent = 0;
    const spend = (invocations: number) => {
      if ((spent += invocations) > DRAWN_PER_CHUNK) throw new Error('past the budget');
    };
    expect(() => drawsOf(pointDraw(DRAWN_PER_CHUNK * 3), new THREE.WebGLRenderTarget(1, 1), spend)).toThrow(
      'past the budget'
    );
    expect(drawn).toEqual([`points 0+${DRAWN_PER_CHUNK}`]);
  });
});
