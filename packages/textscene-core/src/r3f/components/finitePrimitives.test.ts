import { describe, expect, it } from 'vitest';
import { FLOATS_PER_TRIANGLE } from '../../godot/math/vector.js';
import { finitePrimitives } from './finitePrimitives';

const FINITE = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const SPOILT = [0, 0, 0, 1, NaN, 0, 0, 1, 0];
const FAR = [5, 5, 5, 6, 5, 5, 5, 6, 5];

const triangles = (...soup: number[][]) => new Float32Array(soup.flat());

describe('finitePrimitives', () => {
  it('returns the arrays it got when every vertex is finite', () => {
    const vertices = { positions: triangles(FINITE, FAR), colors: triangles(FINITE, FAR) };
    const kept = finitePrimitives(vertices, FLOATS_PER_TRIANGLE);
    expect(kept.positions).toBe(vertices.positions);
    expect(kept.colors).toBe(vertices.colors);
  });

  it('leaves out a whole triangle for one NaN vertex, with its colours', () => {
    const positions = triangles(FINITE, SPOILT, FAR);
    const colors = triangles(FAR, FINITE, FINITE);
    const kept = finitePrimitives({ positions, colors }, FLOATS_PER_TRIANGLE);
    expect(kept).toEqual({ positions: triangles(FINITE, FAR), colors: triangles(FAR, FINITE) });
  });

  it('leaves nothing of a lone triangle that has an infinite vertex', () => {
    const positions = triangles(SPOILT.map((value) => (Number.isNaN(value) ? Infinity : value)));
    expect(finitePrimitives({ positions }, FLOATS_PER_TRIANGLE).positions).toHaveLength(0);
  });
});
