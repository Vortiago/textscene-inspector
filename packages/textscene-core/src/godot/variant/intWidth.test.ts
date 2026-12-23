import { describe, expect, it } from 'vitest';
import { isInInt64 } from './intWidth.js';

describe('isInInt64', () => {
  it('includes -2^63 and ends below 2^63, which INT64_MAX rounds up to', () => {
    expect(isInInt64(-(2 ** 63))).toBe(true);
    expect(isInInt64(2 ** 63 - 1024)).toBe(true);
    expect(isInInt64(2 ** 63)).toBe(false);
  });

  it('ends at the double below -2^63', () => {
    expect(isInInt64(-(2 ** 63) - 2048)).toBe(false);
  });

  it('is false for a number that is not finite', () => {
    expect(isInInt64(Infinity)).toBe(false);
    expect(isInInt64(NaN)).toBe(false);
  });
});
