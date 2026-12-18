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

  it('gives NaN for a zero vector', () => {
    expect(normalizeInto([0, 0, 0], [0, 0, 0])).toEqual([NaN, NaN, NaN]);
  });
});
