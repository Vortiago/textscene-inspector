import { describe, expect, it } from 'vitest';
import { LightBounds } from './lightBounds.js';

describe('LightBounds.set', () => {
  it('mirrors the extents in X and Y and keeps the given depths', () => {
    const bounds = new LightBounds().set(3, 4, -7, 1);

    expect(bounds.min).toEqual([-3, -4, -7]);
    expect(bounds.max).toEqual([3, 4, 1]);
  });

  it('rewrites both tuples in place when the extents shrink to zero', () => {
    const bounds = new LightBounds().set(3, 4, -7, 1);
    const { min, max } = bounds;

    expect(bounds.set(0, 0, 0, 0)).toBe(bounds);
    expect(bounds.min).toBe(min);
    expect(bounds.max).toBe(max);
    expect(min).toEqual([-0, -0, 0]);
    expect(max).toEqual([0, 0, 0]);
  });

  it('replaces the old extent even when the new one is invalid', () => {
    const bounds = new LightBounds().set(3, 4, -7, 1);

    bounds.set(NaN, 2, -1, 0);

    expect(bounds.min[0]).toBeNaN();
    expect(bounds.max[0]).toBeNaN();
  });
});
