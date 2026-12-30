import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { cellReach } from './cellReach';

describe('cellReach', () => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  afterEach(() => warn.mockClear());
  afterAll(() => warn.mockRestore());

  const reachOf = (radius: number, cell_size: number) => cellReach({ radius, cell_size });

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
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('need 513 cells to each side, expected at most 512')
    );
  });

  it('warns once for each refused count (edge case)', () => {
    [600, 600, 700].forEach((radius) => reachOf(radius, 1));
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
