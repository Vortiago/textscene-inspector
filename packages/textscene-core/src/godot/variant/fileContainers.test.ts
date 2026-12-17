import { describe, expect, it } from 'vitest';
import { FileContainers, hasAssignedDictionaryEntries } from './fileContainers';
import { VARIANT_TYPE as T } from './variantType';
import type { ContainerType, VariantValue } from './variantValue';

const int = (value: number): VariantValue => ({ type: T.INT, value });
const float = (value: number): VariantValue => ({ type: T.FLOAT, value });
const text = (value: string): VariantValue => ({ type: T.STRING, value });
const INT_TYPE: ContainerType = { builtin: T.INT };
const SCRIPT_TYPE: ContainerType = { unverifiedScript: { path: 'res://s.gd' } };

describe('FileContainers.dictionary', () => {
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

  it('empties a typed dictionary with an entry its types refuse', () => {
    const dictionary = new FileContainers().dictionary({
      type: T.DICTIONARY,
      entries: [[text('x'), int(1)]],
      keyType: INT_TYPE,
    });
    expect(dictionary.entries).toEqual([]);
  });

  it('keeps the declared types of a typed dictionary', () => {
    const dictionary = new FileContainers().dictionary({
      type: T.DICTIONARY,
      entries: [],
      keyType: INT_TYPE,
    });
    expect(dictionary.keyType).toBe(INT_TYPE);
  });

  it('casts the known side when the other side is an unverified script', () => {
    const nil: VariantValue = { type: T.NIL };
    const dictionary = new FileContainers().dictionary({
      type: T.DICTIONARY,
      entries: [
        [float(1), nil],
        [int(1), nil],
      ],
      keyType: INT_TYPE,
      valueType: SCRIPT_TYPE,
    });
    expect(dictionary.entries).toEqual([[int(1), nil]]);
  });
});

describe('FileContainers.typed', () => {
  it('casts every entry to the declared types', () => {
    const dictionary = new FileContainers().typed({
      type: T.DICTIONARY,
      entries: [[float(1.5), float(2.5)]],
      keyType: INT_TYPE,
      valueType: INT_TYPE,
    });
    expect(dictionary.entries).toEqual([[int(1), int(2)]]);
  });

  it('returns the entries of an untyped dictionary as they are', () => {
    const entries: [VariantValue, VariantValue][] = [[float(1), int(2)]];
    expect(new FileContainers().typed({ type: T.DICTIONARY, entries }).entries).toBe(entries);
  });

  it('takes an unverified script as valid, so it refuses a non-object entry', () => {
    const dictionary = new FileContainers().typed({
      type: T.DICTIONARY,
      entries: [[int(1), int(2)]],
      valueType: SCRIPT_TYPE,
    });
    expect(dictionary.entries).toEqual([]);
  });
});

describe('hasAssignedDictionaryEntries', () => {
  const entries: [VariantValue, VariantValue][] = [[int(1), int(2)]];

  it('answers true for a typed dictionary that keeps an entry', () => {
    expect(hasAssignedDictionaryEntries({ type: T.DICTIONARY, entries, keyType: INT_TYPE })).toBe(true);
  });

  it('answers false for a typed dictionary that refuses its entry', () => {
    expect(hasAssignedDictionaryEntries({ type: T.DICTIONARY, entries, valueType: SCRIPT_TYPE })).toBe(false);
  });

  it('answers false for an empty typed dictionary', () => {
    expect(hasAssignedDictionaryEntries({ type: T.DICTIONARY, entries: [], keyType: INT_TYPE })).toBe(false);
  });
});

describe('FileContainers.array', () => {
  it('casts a typed array’s elements and keeps its element type', () => {
    const array = new FileContainers().array({
      type: T.ARRAY,
      elements: [float(-1.7)],
      elementType: INT_TYPE,
    });
    expect(array).toEqual({ type: T.ARRAY, elements: [int(-1)], elementType: INT_TYPE });
  });

  it('empties a typed array with an element its type refuses', () => {
    const array = new FileContainers().array({ type: T.ARRAY, elements: [text('x')], elementType: INT_TYPE });
    expect(array).toEqual({ type: T.ARRAY, elements: [], elementType: INT_TYPE });
  });

  it('keeps every element of an array an unverified script types', () => {
    const value: VariantValue = { type: T.ARRAY, elements: [int(1)], elementType: SCRIPT_TYPE };
    expect(new FileContainers().array(value)).toBe(value);
  });
});
