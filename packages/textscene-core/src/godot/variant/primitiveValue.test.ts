import { describe, expect, it } from 'vitest';
import { VARIANT_TYPE as T } from './variantType.js';
import { variantValueOfPrimitive } from './primitiveValue.js';

describe('variantValueOfPrimitive', () => {
  it.each([
    [true, T.BOOL],
    [1, T.INT],
    [1.5, T.FLOAT],
    ['Main', T.STRING],
  ])('reads %s as Variant type %i', (value, type) => {
    expect(variantValueOfPrimitive(value)).toEqual({ type, value });
  });

  it('reads -0 as an int, since it is whole', () => {
    expect(variantValueOfPrimitive(-0).type).toBe(T.INT);
  });

  it('reads NaN as a float', () => {
    expect(variantValueOfPrimitive(Number.NaN).type).toBe(T.FLOAT);
  });
});
