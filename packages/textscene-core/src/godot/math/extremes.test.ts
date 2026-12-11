import { describe, expect, it } from 'vitest';
import { maxOf, minOf } from './extremes.js';

describe('maxOf', () => {
  it('returns the largest value', () => {
    expect(maxOf([3, -1, 7, 2])).toBe(7);
  });

  it('returns -Infinity for no values', () => {
    expect(maxOf([])).toBe(-Infinity);
  });

  it('reads any iterable', () => {
    expect(maxOf(new Set([1, 5, 2]).values())).toBe(5);
  });

  it('answers NaN when a value is NaN, like Math.max', () => {
    expect(maxOf([1, NaN, 2])).toBeNaN();
  });

  it('handles more values than a spread call accepts', () => {
    const values = new Array<number>(500_000).fill(1);
    values[400_000] = 9;
    expect(maxOf(values)).toBe(9);
  });
});

describe('maxOf on signed zero', () => {
  it('returns positive zero, as Math.max does', () => {
    expect(Object.is(maxOf([-0, 0]), 0)).toBe(true);
  });
});

describe('minOf', () => {
  it('returns the smallest value', () => {
    expect(minOf([3, -1, 7, 2])).toBe(-1);
  });

  it('returns Infinity for no values', () => {
    expect(minOf([])).toBe(Infinity);
  });

  it('answers NaN when a value is NaN, like Math.min', () => {
    expect(minOf([1, NaN, 2])).toBeNaN();
  });

  it('handles more values than a spread call accepts', () => {
    const values = new Array<number>(500_000).fill(5);
    values[400_000] = -9;
    expect(minOf(values)).toBe(-9);
  });
});

describe('minOf on signed zero', () => {
  it('returns negative zero, as Math.min does', () => {
    expect(Object.is(minOf([0, -0]), -0)).toBe(true);
  });
});
