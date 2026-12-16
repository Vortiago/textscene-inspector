import { describe, expect, it } from 'vitest';
import type { StructNode } from '../../language/shaderTree.js';
import type { Value } from './lanes.js';
import { cloned, equalValues, zeroValue, type StructOf } from './values.js';

const NO_STRUCTS: StructOf = () => undefined;

const POSITION = { file: 'values.glsl', line: 1, column: 1 };

const pair: StructNode = {
  kind: 'struct',
  name: 'Pair',
  members: [
    { name: 'flag', type: 'bool' },
    { name: 'point', type: 'vec2' },
    { name: 'counts', type: 'int', arraySize: 2 },
  ],
  position: POSITION,
};

const structOf: StructOf = (type) => (type === 'Pair' ? pair : undefined);

describe('cloned', () => {
  it('returns a lane as it is', () => {
    expect(cloned(3)).toBe(3);
    expect(cloned(false)).toBe(false);
  });

  it('copies the nested arrays of a value, so a write to the copy leaves the original', () => {
    const original: Value = [1, [2, 3]];
    const copy = cloned(original) as Value[];
    (copy[1] as Value[])[0] = 9;
    expect(original).toEqual([1, [2, 3]]);
    expect(copy).toEqual([1, [9, 3]]);
  });

  it('copies an empty array to another empty array', () => {
    const original: Value = [];
    const copy = cloned(original);
    expect(copy).toEqual([]);
    expect(copy).not.toBe(original);
  });
});

describe('zeroValue', () => {
  it('gives 0 for a numeric scalar and false for a bool', () => {
    expect(zeroValue('float', undefined, NO_STRUCTS)).toBe(0);
    expect(zeroValue('bool', undefined, NO_STRUCTS)).toBe(false);
  });

  it('gives one zero lane for each component of a vector or column of a matrix', () => {
    expect(zeroValue('bvec3', undefined, NO_STRUCTS)).toEqual([false, false, false]);
    expect(zeroValue('mat2x3', undefined, NO_STRUCTS)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('gives one zero for each element of an array, an array type in the name included', () => {
    expect(zeroValue('uint', 3, NO_STRUCTS)).toEqual([0, 0, 0]);
    expect(zeroValue('vec2[2]', undefined, NO_STRUCTS)).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('gives an empty array for an array of no elements', () => {
    expect(zeroValue('float', 0, NO_STRUCTS)).toEqual([]);
  });

  it('gives a zero for each member of a struct, in declaration order', () => {
    expect(zeroValue('Pair', undefined, structOf)).toEqual([false, [0, 0], [0, 0]]);
  });

  it('gives each element of a struct array its own zero', () => {
    const [first, second] = zeroValue('Pair', 2, structOf) as Value[][];
    (first![1] as Value[])[0] = 5;
    expect(second![1]).toEqual([0, 0]);
  });

  it('refuses a type that is neither a value type nor a struct', () => {
    expect(() => zeroValue('sampler2D', undefined, NO_STRUCTS)).toThrow(
      'expected a value type or a struct, got sampler2D'
    );
  });
});

describe('equalValues', () => {
  it('compares two lanes by value', () => {
    expect(equalValues(1, 1)).toBe(true);
    expect(equalValues(1, 2)).toBe(false);
  });

  it('compares a vector lane by lane', () => {
    expect(equalValues([1, 2], [1, 2])).toBe(true);
    expect(equalValues([1, 2], [1, 3])).toBe(false);
  });

  it('compares nested members and elements', () => {
    expect(equalValues([true, [1, 2], [[3], [4]]], [true, [1, 2], [[3], [4]]])).toBe(true);
    expect(equalValues([true, [1, 2], [[3], [4]]], [true, [1, 2], [[3], [5]]])).toBe(false);
  });

  it('holds two arrays of different lengths unequal', () => {
    expect(equalValues([1], [1, 2])).toBe(false);
  });

  it('holds two empty arrays equal', () => {
    expect(equalValues([], [])).toBe(true);
  });

  it('holds NaN unequal to itself, as GLSL does', () => {
    expect(equalValues(NaN, NaN)).toBe(false);
  });
});
