import { describe, expect, it } from 'vitest';
import {
  DUAL_PARABOLOID_CULL_PLANES,
  positionalLightBounds,
  positionalShadowNear,
  positionalShadowNormalBias,
  positionalSoftShadowScale,
  searchesBlockers,
  spotShadowDepthBias,
} from './positionalShadow';

describe('positionalShadowNear', () => {
  it('renders from 0.025 for any range longer than that', () => {
    expect(positionalShadowNear(8)).toBe(0.025);
  });

  it('takes the range when it is shorter (edge case)', () => {
    expect(positionalShadowNear(0.01)).toBe(0.01);
  });

  it('passes a non-finite range through (error case)', () => {
    expect(positionalShadowNear(Number.NaN)).toBeNaN();
  });
});

describe('positionalShadowNormalBias', () => {
  it('is the default bias times ten texels of the largest root slot', () => {
    expect(positionalShadowNormalBias(1, 1024)).toBeCloseTo(10 / 1024, 12);
  });

  it('doubles when the slot halves', () => {
    expect(positionalShadowNormalBias(1, 512)).toBeCloseTo(2 * positionalShadowNormalBias(1, 1024), 12);
  });

  it('is zero for a light with no normal bias (edge case)', () => {
    expect(positionalShadowNormalBias(0, 1024)).toBe(0);
  });

  it('is infinite for a slot of no texels (error case)', () => {
    expect(positionalShadowNormalBias(1, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('spotShadowDepthBias', () => {
  it('is the default bias over 100 times the default soft shadow scale', () => {
    expect(spotShadowDepthBias(0.03, 2)).toBeCloseTo(0.0006, 12);
  });

  it('is zero for a light with no blur (edge case)', () => {
    expect(spotShadowDepthBias(0.03, 0)).toBe(0);
  });

  it('passes a non-finite bias through (error case)', () => {
    expect(spotShadowDepthBias(Number.NaN, 2)).toBeNaN();
  });
});

describe('positionalLightBounds', () => {
  it('is a cube of the range round an omni light', () => {
    expect(positionalLightBounds(5, null)).toEqual({ min: [-5, -5, -5], max: [5, 5, 5] });
  });

  it('is the cone along -Z for a spot light', () => {
    const { min, max } = positionalLightBounds(10, Math.PI / 6);
    expect(min[0]).toBeCloseTo(-5, 12);
    expect(min[2]).toBe(-10);
    expect(max[1]).toBeCloseTo(5, 12);
    expect(max[2]).toBe(0);
  });

  it('is the whole cube for a spot light wider than a hemisphere (edge case)', () => {
    expect(positionalLightBounds(2, 1.8)).toEqual({ min: [-2, -2, -2], max: [2, 2, 2] });
  });

  it('carries a non-finite angle into the box (error case)', () => {
    expect(positionalLightBounds(2, Number.NaN).min[0]).toBeNaN();
  });
});

describe('searchesBlockers', () => {
  it('searches for a light with a size and a blur', () => {
    expect(searchesBlockers(0.5, 1)).toBe(true);
  });

  it('filters a light without a size (edge case)', () => {
    expect(searchesBlockers(0, 1)).toBe(false);
  });

  it('filters a sized light without a blur (edge case)', () => {
    expect(searchesBlockers(0.5, 0)).toBe(false);
  });
});

describe('positionalSoftShadowScale', () => {
  it('scales a sized light by the blur alone', () => {
    expect(positionalSoftShadowScale(0.5, 1, 4)).toBe(1);
  });

  it.each([
    [1, 1.5],
    [2, 3],
    [4, 6],
  ])(
    'filters a light without a size at the blur times the quality radius %s (edge case)',
    (radius, scale) => {
      expect(positionalSoftShadowScale(0, 1.5, radius)).toBe(scale);
    }
  );

  it('filters a light without a blur at no radius, whatever its size (edge case)', () => {
    expect(positionalSoftShadowScale(0.5, 0, 2)).toBe(0);
  });
});

describe('DUAL_PARABOLOID_CULL_PLANES', () => {
  /** Whether a light-space point lies inside every plane of `pass` for a light of `range`. */
  const holds = (pass: 0 | 1, range: number, point: [number, number, number]) =>
    DUAL_PARABOLOID_CULL_PLANES[pass].every(
      ([x, y, z, reach]) => x * point[0] + y * point[1] + z * point[2] <= reach * range + 1e-9
    );

  it('holds the -Z half in the first pass and the +Z half in the second', () => {
    expect(holds(0, 5, [0, 0, -2])).toBe(true);
    expect(holds(0, 5, [0, 0, 2])).toBe(false);
    expect(holds(1, 5, [0, 0, 2])).toBe(true);
    expect(holds(1, 5, [0, 0, -2])).toBe(false);
  });

  it('holds a point on the seam in both passes (edge case)', () => {
    expect(holds(0, 5, [1, 0, 0])).toBe(true);
    expect(holds(1, 5, [1, 0, 0])).toBe(true);
  });

  it('holds nothing past the range along the axis (error case)', () => {
    expect(holds(0, 5, [0, 0, -5.5])).toBe(false);
  });
});
