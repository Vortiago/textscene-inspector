import { describe, expect, it } from 'vitest';
import { shownValue } from './shownValue.js';

describe('shownValue', () => {
  it.each([
    [7, '7'],
    [Number.NaN, 'NaN'],
    [true, 'true'],
    [undefined, 'undefined'],
    [null, 'null'],
    ['linear', 'linear'],
  ])('shows %s as it is', (value, text) => {
    expect(shownValue(value)).toBe(text);
  });

  it('shows a long string by its length', () => {
    expect(shownValue('x'.repeat(100))).toBe('a string of 100 characters');
  });

  it('shows a typed array by its kind and length, not its elements', () => {
    expect(shownValue(new Uint8Array(2 ** 20))).toBe('Uint8Array of 1048576 elements');
  });

  it('shows an array by its length', () => {
    expect(shownValue([1, 2, 3])).toBe('Array of 3 elements');
  });

  it('shows another object by its kind alone', () => {
    expect(shownValue({ toString: () => 'x'.repeat(1000) })).toBe('Object');
  });
});
