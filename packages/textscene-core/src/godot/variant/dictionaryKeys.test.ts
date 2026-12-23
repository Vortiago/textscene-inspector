import { describe, expect, it } from 'vitest';
import { dictionaryField, missingKey } from './dictionaryKeys';
import { strToVar } from './strToVar';
import { VARIANT_TYPE } from './variantType';
import { NIL_VALUE } from './variantValue';

const REQUIRED = [
  { key: 'name', guard: 'f.cpp:1' },
  { key: 'speed', guard: 'f.cpp:2' },
];

describe('dictionaryField', () => {
  it('finds a String and a StringName key, and no other', () => {
    expect(dictionaryField(strToVar('{ "name": 5 }'), 'name')).toEqual({ type: VARIANT_TYPE.INT, value: 5 });
    expect(dictionaryField(strToVar('{ &"name": 5 }'), 'name')).toEqual({ type: VARIANT_TYPE.INT, value: 5 });
    expect(dictionaryField(strToVar('{ NodePath("name"): 5 }'), 'name')).toEqual(NIL_VALUE);
  });

  it('gives NIL for a value that is no Dictionary', () => {
    expect(dictionaryField(strToVar('["name"]'), 'name')).toEqual(NIL_VALUE);
  });

  // Godot 4.6.3 reads 2 back.
  it('takes the last value of a key that stands twice, once as a StringName', () => {
    const twice = strToVar('{ "name": 1, &"name": 2 }');
    expect(dictionaryField(twice, 'name')).toEqual({ type: VARIANT_TYPE.INT, value: 2 });
  });
});

describe('missingKey', () => {
  it('names the first required key the Dictionary lacks', () => {
    expect(missingKey(strToVar('{ "name": null }'), REQUIRED)).toBe(REQUIRED[1]);
    expect(missingKey(strToVar('{}'), REQUIRED)).toBe(REQUIRED[0]);
  });

  it('names the first key for a value that is no Dictionary', () => {
    expect(missingKey(strToVar('5'), REQUIRED)).toBe(REQUIRED[0]);
  });

  it('names none when a key holds null: `Dictionary::has` asks for the key alone', () => {
    expect(missingKey(strToVar('{ "name": null, "speed": null }'), REQUIRED)).toBeUndefined();
  });
});
