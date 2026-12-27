import { describe, expect, it } from 'vitest';
import { fitsClusterMasks } from './maskLimits.js';

describe('fitsClusterMasks', () => {
  it('fits 32 rows in each of the four channels at once', () => {
    expect(fitsClusterMasks(32, 32, 0, 32, 32)).toBe(true);
  });

  it('needs a full list when one channel overflows even if the others are empty', () => {
    expect(fitsClusterMasks(33, 0, 0, 0, 0)).toBe(false);
    expect(fitsClusterMasks(0, 33, 0, 0, 0)).toBe(false);
    expect(fitsClusterMasks(0, 0, 0, 33, 0)).toBe(false);
    expect(fitsClusterMasks(0, 0, 0, 0, 33)).toBe(false);
  });

  it('needs a full list even for a single area light', () => {
    expect(fitsClusterMasks(0, 0, 1, 0, 0)).toBe(false);
  });
});
