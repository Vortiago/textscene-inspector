import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { cellReach, rootMotionGrid, type RootMotionGrid } from './rootMotionGrid';

const color = { r: 0.5, g: 0.5, b: 1, a: 1 };
const gridOf = (radius: number, cell_size: number, look = color) =>
  rootMotionGrid({ radius, cell_size, color: look })!;

const vertexCount = ({ positions }: RootMotionGrid) => positions.length / 3;
const vertex = ({ positions }: RootMotionGrid, i: number) => Array.from(positions.subarray(i * 3, i * 3 + 3));

/** The stored alpha byte of the first vertex at `x` and `z`. */
function alphaAt(grid: RootMotionGrid, x: number, z: number): number {
  const at = Array.from({ length: vertexCount(grid) }, (_, i) => i).find(
    (i) => grid.positions[i * 3] === x && grid.positions[i * 3 + 2] === z
  )!;
  return grid.colors[at * 4 + 3]!;
}

describe('rootMotionGrid', () => {
  // Godot 4.6.3: `mesh_surface_get_arrays` of the first two views.
  it.each([
    [10, 1, 1936],
    [2, 1, 144],
    [8, 2, 400],
    [1, 0.3, 256],
  ])('covers radius %f in cells of %f with %i vertices', (radius, cellSize, count) => {
    expect(vertexCount(gridOf(radius, cellSize))).toBe(count);
  });

  it('draws the x side and then the z side of each cell, from the corner past the radius', () => {
    const grid = gridOf(2, 1);
    expect([0, 1, 2, 3].map((i) => vertex(grid, i))).toEqual([
      [-3, 0, -3],
      [-2, 0, -3],
      [-3, 0, -3],
      [-3, 0, -2],
    ]);
  });

  it('spaces the vertices by the cell size', () => {
    expect(vertex(gridOf(8, 2), 0)).toEqual([-10, 0, -10]);
  });

  it('fades the alpha from the origin to the radius, truncated to a byte', () => {
    const grid = gridOf(10, 1);
    expect([0, 1, 5, 10, 11].map((x) => alphaAt(grid, x, 0))).toEqual([255, 229, 127, 0, 0]);
  });

  it('fades by the distance in the plane', () => {
    const grid = gridOf(10, 1);
    expect([alphaAt(grid, 0, 5), alphaAt(grid, 3, 4), alphaAt(grid, -3, -4)]).toEqual([127, 127, 127]);
  });

  it('rounds the quotient to a float before it truncates the byte (edge case)', () => {
    const grid = gridOf(10, 1);
    expect([alphaAt(grid, 6, 0), alphaAt(grid, 8, 0)]).toEqual([101, 50]);
  });

  it('fades from the alpha of the colour', () => {
    expect(alphaAt(gridOf(10, 1, { ...color, a: 0.5 }), 0, 0)).toBe(127);
  });

  it('stores the colour as clamped, truncated bytes', () => {
    const { colors } = gridOf(2, 1, { r: 0.5, g: 2, b: -1, a: 1 });
    expect(Array.from(colors.subarray(0, 3))).toEqual([127, 255, 0]);
  });

  it('is opaque throughout for a negative radius and cell size (edge case)', () => {
    const { colors } = gridOf(-2, -1);
    expect(colors.filter((_, channel) => channel % 4 === 3)).toEqual(new Uint8Array(144).fill(255));
  });

  it('is nothing for a look with no cell (edge case)', () => {
    expect(rootMotionGrid({ radius: 2, cell_size: 0, color })).toBeNull();
  });
});

describe('cellReach', () => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  afterEach(() => warn.mockClear());
  afterAll(() => warn.mockRestore());

  const reachOf = (radius: number, cell_size: number) =>
    cellReach({ radius, cell_size, color: { ...color } });

  it('goes one cell past the radius', () => {
    expect(reachOf(10, 1)).toBe(11);
  });

  it.each([
    [0, 1],
    [-2, 1],
    [2, 0],
    [2, -1],
    [Infinity, 1],
    [2, Infinity],
    [1e30, 1e-10],
  ])('is nothing, with no warning, for radius %f and cell size %f (edge case)', (radius, cellSize) => {
    expect(reachOf(radius, cellSize)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes the sign of the quotient, so two negative values make cells (edge case)', () => {
    expect(reachOf(-2, -1)).toBe(3);
  });

  it('is up to 512 cells', () => {
    expect(reachOf(511, 1)).toBe(512);
  });

  it('is nothing, with a warning, for one cell more (error case)', () => {
    expect(reachOf(512, 1)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('513 cells to each side are too many'));
  });
});
