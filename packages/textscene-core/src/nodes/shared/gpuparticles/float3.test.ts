import { describe, expect, it } from 'vitest';
import { crossInto, normalizeInto, scaleInto, setFloat3, subtractInto, type Float3 } from './float3';

describe('float3 operations into an out vector', () => {
  it('sets the three lanes and returns the out vector', () => {
    const out: Float3 = [0, 0, 0];
    expect(setFloat3(out, 1, 2, 3)).toBe(out);
    expect(out).toEqual([1, 2, 3]);
  });

  it('subtracts into one of its own arguments', () => {
    const a: Float3 = [5, 7, 9];
    subtractInto(a, a, [1, 2, 3]);
    expect(a).toEqual([4, 5, 6]);
  });

  it('rounds a scale to a float as the GPU does', () => {
    expect(scaleInto([0, 0, 0], [0.1, 1, -2], 3)).toEqual([Math.fround(0.1 * 3), 3, -6]);
  });

  it('crosses X with Y into Z', () => {
    expect(crossInto([0, 0, 0], [1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
  });

  it('normalizes to unit length', () => {
    expect(normalizeInto([0, 0, 0], [3, 0, 4])).toEqual([Math.fround(0.6), 0, Math.fround(0.8)]);
  });

  it('normalizes a negative vector', () => {
    expect(normalizeInto([0, 0, 0], [0, -2, 0])).toEqual([0, -1, 0]);
  });

  it('sets a lane to zero and a negative value', () => {
    expect(setFloat3([1, 1, 1], 0, -2, 0.5)).toEqual([0, -2, 0.5]);
  });

  it('sets the lanes without rounding them', () => {
    expect(setFloat3([0, 0, 0], 0.1, 0.2, 0.3)).toEqual([0.1, 0.2, 0.3]);
  });

  it('subtracts a vector from itself to zero', () => {
    expect(subtractInto([9, 9, 9], [1.5, -2, 3], [1.5, -2, 3])).toEqual([0, 0, 0]);
  });

  it('subtracts a larger vector to negative lanes', () => {
    expect(subtractInto([0, 0, 0], [1, 1, 1], [3, 4, 5])).toEqual([-2, -3, -4]);
  });

  it('scales by zero to a zero vector', () => {
    expect(scaleInto([1, 1, 1], [2, 3, 4], 0)).toEqual([0, 0, 0]);
  });

  it('scales by a negative factor to the opposite vector', () => {
    expect(scaleInto([0, 0, 0], [2, 3, 4], -1)).toEqual([-2, -3, -4]);
  });

  it('crosses Y with X into negative Z', () => {
    expect(crossInto([0, 0, 0], [0, 1, 0], [1, 0, 0])).toEqual([0, 0, -1]);
  });

  it('crosses parallel vectors to zero', () => {
    expect(crossInto([9, 9, 9], [1, 2, 3], [2, 4, 6])).toEqual([0, 0, 0]);
  });

  it('crosses (1,2,3) with (4,5,6) to (-3,6,-3)', () => {
    expect(crossInto([0, 0, 0], [1, 2, 3], [4, 5, 6])).toEqual([-3, 6, -3]);
  });

  it('gives NaN for a zero vector', () => {
    expect(normalizeInto([0, 0, 0], [0, 0, 0])).toEqual([NaN, NaN, NaN]);
  });
});
