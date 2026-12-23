import { describe, expect, it } from 'vitest';
import { isPastEnd } from './setterEnd';

describe('isPastEnd', () => {
  it('is true on the far side of each end', () => {
    expect(isPastEnd(-1, 'min', { at: 0 })).toBe(true);
    expect(isPastEnd(1, 'min', { at: 0 })).toBe(false);
    expect(isPastEnd(5, 'max', { at: 4 })).toBe(true);
    expect(isPastEnd(3, 'max', { at: 4 })).toBe(false);
  });

  it('takes the endpoint, unless the end is exclusive', () => {
    expect(isPastEnd(0, 'min', { at: 0 })).toBe(false);
    expect(isPastEnd(0, 'min', { at: 0, exclusive: true })).toBe(true);
    expect(isPastEnd(4, 'max', { at: 4, exclusive: true })).toBe(true);
  });

  it('is false for NaN, which passes a C++ comparison', () => {
    expect(isPastEnd(NaN, 'min', { at: 0, exclusive: true })).toBe(false);
  });
});
