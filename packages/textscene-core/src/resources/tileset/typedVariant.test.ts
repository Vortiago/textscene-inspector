import { describe, expect, it } from 'vitest';
import { VARIANT_TYPE } from '../../godot/variant/variantType';
import { boolVariant, intVariant, isVariantOf } from './typedVariant';

describe('isVariantOf', () => {
  it.each([
    ['1', VARIANT_TYPE.INT, true],
    ['1.0', VARIANT_TYPE.INT, false],
    ['1.0', VARIANT_TYPE.FLOAT, true],
    ['1', VARIANT_TYPE.FLOAT, false],
    ['not a value', VARIANT_TYPE.INT, false],
  ])('reads %s for type %i as %s', (raw, type, expected) => {
    expect(isVariantOf(raw, type)).toBe(expected);
  });
});

describe('intVariant', () => {
  it.each([
    ['7', 7],
    ['-2', -2],
    ['1.0', undefined],
    ['"7"', undefined],
  ])('reads %s as %s', (raw, expected) => {
    expect(intVariant(raw)).toBe(expected);
  });
});

describe('boolVariant', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['1', undefined],
  ])('reads %s as %s', (raw, expected) => {
    expect(boolVariant(raw)).toBe(expected);
  });
});
