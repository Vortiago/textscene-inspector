import { describe, expect, it } from 'vitest';
import { transform3DOf } from '../math/transform3d';
import { transform3DText, transform3DVariant } from './transform3DVariant';
import { VARIANT_TYPE } from './variantType';

const SHEARED = transform3DOf([1, 0.5, 0, 0, 1, 0.25, 0, 0, 1], { x: 1, y: 2, z: 3 });
const NAN_BASIS = transform3DOf([NaN, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: 0, z: 0 });
const NEGATIVE_ZERO = transform3DOf([1, -0, 0, 0, 1, 0, 0, 0, 1], { x: -0, y: 0, z: Math.fround(0.1) });

describe('transform3DVariant', () => {
  it('lists the basis by rows, then the origin', () => {
    expect(transform3DVariant(SHEARED)).toEqual({
      type: VARIANT_TYPE.TRANSFORM3D,
      value: [1, 0.5, 0, 0, 1, 0.25, 0, 0, 1, 1, 2, 3],
    });
  });

  it('keeps a value that is not a number', () => {
    expect(transform3DVariant(NAN_BASIS)).toMatchObject({ value: [NaN, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] });
  });

  it('keeps the sign of a zero', () => {
    expect(transform3DVariant(NEGATIVE_ZERO)).toMatchObject({
      value: [1, -0, 0, 0, 1, 0, 0, 0, 1, -0, 0, Math.fround(0.1)],
    });
  });
});

describe('transform3DText', () => {
  it('writes the numbers Godot writes', () => {
    expect(transform3DText(SHEARED)).toBe('Transform3D(1, 0.5, 0, 0, 1, 0.25, 0, 0, 1, 1, 2, 3)');
  });

  it('writes nan for a value that is not a number', () => {
    expect(transform3DText(NAN_BASIS)).toBe('Transform3D(nan, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)');
  });

  it('writes a negative zero as 0, and a float32 with its own digits', () => {
    expect(transform3DText(NEGATIVE_ZERO)).toBe('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0.1)');
  });
});
