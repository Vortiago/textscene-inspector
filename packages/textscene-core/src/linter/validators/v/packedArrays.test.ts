import { describe, expect, it } from 'vitest';
import { packedArrayForms } from '../../../godot/variant/variantParser.js';
import { intArrayElements } from './packedArrays.js';

describe('intArrayElements', () => {
  const elementsOf = (value: string) => intArrayElements(packedArrayForms('PackedInt32Array'), value);

  it.each(['PackedInt32Array(0, 3)', 'Array[int]([0, 3])', '[0, 3]', '[0, 3,]'])(
    'gives two in %s',
    (value) => {
      expect(elementsOf(value)).toHaveLength(2);
    }
  );

  it('gives none in an empty array', () => {
    expect(elementsOf('[]')).toEqual([]);
  });

  it('keeps the empty text a trailing comma leaves in the packed call, which Godot refuses', () => {
    expect(elementsOf('PackedInt32Array(0,)')).toEqual(['0', '']);
  });

  it('is null for a value that is no array', () => {
    expect(elementsOf('5')).toBeNull();
  });
});
