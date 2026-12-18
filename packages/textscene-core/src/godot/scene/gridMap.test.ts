import { describe, expect, it } from 'vitest';
import { gridMapOctantCoord } from './gridMap';

describe('gridMapOctantCoord', () => {
  it.each([
    [0, 8, 0],
    [7, 8, 0],
    [8, 8, 1],
    [-1, 8, -1],
    [-8, 8, -1],
    [-9, 8, -2],
    [5, 1, 5],
    [-5, 1, -5],
  ])('puts cell %i at octant size %i in octant %i, as grid_map.cpp:544 does', (cell, size, octant) => {
    expect(gridMapOctantCoord(cell, size)).toBe(octant);
  });

  it('truncates as C++ integer division does for a negative size', () => {
    expect(gridMapOctantCoord(5, -2)).toBe(-2);
    expect(gridMapOctantCoord(-5, -2)).toBe(1);
  });
});
