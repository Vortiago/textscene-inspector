import { describe, expect, it } from 'vitest';
import { SIMPLIFY_LOCK_BORDER, simplifyScale, simplifyWithAttributes } from './simplifier';

/** A flat grid of `cells` by `cells` quads in the XZ plane. */
function flatGrid(cells: number): { positions: Float32Array; indices: number[] } {
  const side = cells + 1;
  const positions = new Float32Array(side * side * 3);
  for (let vertex = 0; vertex < side * side; vertex++) {
    positions[vertex * 3] = vertex % side;
    positions[vertex * 3 + 2] = Math.floor(vertex / side);
  }
  const indices: number[] = [];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const corner = row * side + column;
      indices.push(corner, corner + side, corner + 1, corner + 1, corner + side, corner + side + 1);
    }
  }
  return { positions, indices };
}

describe('simplifyScale', () => {
  it('is the largest extent of the box', () => {
    expect(simplifyScale(new Float32Array([0, 0, 0, 2, 5, 1]))).toBe(5);
  });

  it('is 0 for one point', () => {
    expect(simplifyScale(new Float32Array([3, 3, 3]))).toBe(0);
  });
});

describe('simplifyScale edge cases', () => {
  it('spans negative coordinates', () => {
    expect(simplifyScale(new Float32Array([-3, -1, -2, 1, 0, 2]))).toBe(4);
  });

  it('is 0 for no points', () => {
    expect(simplifyScale(new Float32Array(0))).toBe(0);
  });

  it('is the shared extent of a cube', () => {
    expect(simplifyScale(new Float32Array([0, 0, 0, 2, 2, 2]))).toBe(2);
  });
});

describe('simplifyWithAttributes', () => {
  it('collapses a flat grid to its target with almost no error', () => {
    const { positions, indices } = flatGrid(4);

    const simplified = simplifyWithAttributes(indices, positions, new Float32Array(0), [], 6, 1, 0);

    expect(simplified.indices.length).toBe(6);
    expect(simplified.error).toBeLessThan(1e-3);
  });

  it('keeps every triangle when the target is all of them', () => {
    const { positions, indices } = flatGrid(2);

    const simplified = simplifyWithAttributes(
      indices,
      positions,
      new Float32Array(0),
      [],
      indices.length,
      1,
      0
    );

    expect(simplified.indices.length).toBe(indices.length);
  });

  it('returns no indices for no triangles', () => {
    const simplified = simplifyWithAttributes([], new Float32Array(0), new Float32Array(0), [], 0, 1, 0);

    expect(simplified.indices.length).toBe(0);
  });

  it('keeps every border vertex of a flat grid when the border is locked', () => {
    const { positions, indices } = flatGrid(4);

    const simplified = simplifyWithAttributes(
      indices,
      positions,
      new Float32Array(0),
      [],
      6,
      1,
      SIMPLIFY_LOCK_BORDER
    );

    const border = [...Array(25).keys()].filter((v) => v % 5 === 0 || v % 5 === 4 || v < 5 || v >= 20);
    expect(border.filter((vertex) => !simplified.indices.includes(vertex))).toEqual([]);
  });

  it('stops short of the target when no collapse fits a zero error', () => {
    const { positions, indices } = flatGrid(2);
    positions[4 * 3 + 1] = 1;

    const simplified = simplifyWithAttributes(indices, positions, new Float32Array(0), [], 6, 0, 0);

    expect(simplified.indices.length).toBeGreaterThan(6);
  });
});
