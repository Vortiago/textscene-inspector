import { describe, expect, it } from 'vitest';
import { proximityProblem } from './proximityScenario.mjs';

const comparison = {
  regional: { width: 320, height: 240, calls: 3, pixels: 5100 },
  full: { width: 320, height: 240, calls: 1, pixels: 76800 },
  difference: 0,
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
});
