import { describe, expect, it } from 'vitest';
import { proximityProblem } from './proximityScenario.mjs';

const comparison = {
  regional: { width: 320, height: 240, calls: 3, pixels: 5100 },
  full: { width: 320, height: 240, calls: 1, pixels: 76800 },
  clippedFull: { width: 320, height: 240, calls: 1, pixels: 76800 },
  clipped: { width: 320, height: 240, calls: 0, pixels: 0, groups: 0 },
  difference: 0,
  clippedDifference: 0,
};

describe('proximityProblem', () => {
  it('accepts the same picture from separate regions and a full copy', () => {
    expect(proximityProblem(comparison)).toBeNull();
  });

  it('rejects a single stale texel even if the blits still cover the right area', () => {
    expect(proximityProblem({ ...comparison, difference: 1 })).toMatch(/1 pixel/);
  });

  it('requires more than one region and a smaller area than the view', () => {
    for (const change of [{ calls: 1 }, { pixels: 0 }, { pixels: 76800 }]) {
      const regional = { ...comparison.regional, ...change };
      expect(proximityProblem({ ...comparison, regional })).toMatch(/regions/);
    }
  });

  it('rejects matching pictures when the reference also copied only part of the view', () => {
    for (const change of [{ pixels: 76799 }, { calls: 2 }, { height: 241 }]) {
      const full = { ...comparison.full, ...change };
      expect(proximityProblem({ ...comparison, full })).toMatch(/full/);
    }
  });

  it('requires a clipped reader to remain in the full capture and cost no copy in the next frame', () => {
    const clippedFull = { ...comparison.clippedFull, calls: 0, pixels: 0 };
    expect(proximityProblem({ ...comparison, clippedFull })).toMatch(/full/);
    for (const change of [{ groups: 1 }, { calls: 1, pixels: 100 }, { width: 0 }]) {
      const clipped = { ...comparison.clipped, ...change };
      expect(proximityProblem({ ...comparison, clipped })).toMatch(/clipped/);
    }
    expect(proximityProblem({ ...comparison, clippedDifference: 3 })).toMatch(/3 pixel/);
  });
});
