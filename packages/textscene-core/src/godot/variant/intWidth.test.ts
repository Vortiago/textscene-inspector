import { describe, expect, it } from 'vitest';
import { isInInt64, narrowFloatToInt64 } from './intWidth.js';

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

describe('narrowFloatToInt64', () => {
  it('truncates inside int64, and gives INT64_MIN outside it as x86_64 does', () => {
    expect(narrowFloatToInt64(-5.9)).toBe(-5);
    expect(narrowFloatToInt64(1e20)).toBe(-(2 ** 63));
  });
});
