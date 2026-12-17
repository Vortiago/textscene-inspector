import { describe, expect, it } from 'vitest';
import { FileContainers } from './fileContainers';
import { VARIANT_TYPE as T } from './variantType';
import type { VariantValue } from './variantValue';

const int = (value: number): VariantValue => ({ type: T.INT, value });
const text = (value: string): VariantValue => ({ type: T.STRING, value });

describe('FileContainers', () => {
  it('keeps the first key of a repeated key and the last value', () => {
    const name: VariantValue = { type: T.STRING_NAME, value: 'a' };
    const dictionary = new FileContainers().dictionary({
      type: T.DICTIONARY,
      entries: [
        [text('a'), int(1)],
        [name, int(2)],
      ],
    });
    expect(dictionary.entries).toEqual([[text('a'), int(2)]]);
  });

  it('empties a typed dictionary with an entry its types refuse, and keeps the types', () => {
    const keyType = { builtin: T.INT };
    const dictionary = new FileContainers().dictionary({
      type: T.DICTIONARY,
      entries: [[text('x'), int(1)]],
      keyType,
    });
    expect(dictionary).toEqual({ type: T.DICTIONARY, entries: [], keyType });
  });

  it('casts a typed array’s elements and keeps its element type', () => {
    const elementType = { builtin: T.INT };
    const array = new FileContainers().array({
      type: T.ARRAY,
      elements: [{ type: T.FLOAT, value: -1.7 }],
      elementType,
    });
    expect(array).toEqual({ type: T.ARRAY, elements: [int(-1)], elementType });
  });

  it('keeps every element of an array an unverified script types', () => {
    const elementType = { unverifiedScript: { path: 'res://s.gd' } };
    const value: VariantValue = { type: T.ARRAY, elements: [int(1)], elementType };
    expect(new FileContainers().array(value)).toBe(value);
  });
});
