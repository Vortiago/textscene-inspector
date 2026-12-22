import { describe, expect, it } from 'vitest';
import { dictionaryField, missingKey } from './dictionaryKeys';
import { strToVar } from './strToVar';
import { VARIANT_TYPE } from './variantType';

const REQUIRED = [
  { key: 'name', guard: 'f.cpp:1' },
  { key: 'speed', guard: 'f.cpp:2' },
];

describe('dictionaryField', () => {
  it('finds a String and a StringName key, and no other', () => {
    expect(dictionaryField(strToVar('{ "name": 5 }'), 'name')).toEqual({ type: VARIANT_TYPE.INT, value: 5 });
    expect(dictionaryField(strToVar('{ &"name": 5 }'), 'name')).toEqual({ type: VARIANT_TYPE.INT, value: 5 });
    expect(dictionaryField(strToVar('{ NodePath("name"): 5 }'), 'name')).toBeUndefined();
  });

  it('finds nothing in a value that is no Dictionary', () => {
    expect(dictionaryField(strToVar('["name"]'), 'name')).toBeUndefined();
  });
});

describe('missingKey', () => {
  it('names the first required key the Dictionary lacks', () => {
    expect(missingKey(strToVar('{ "name": null }'), REQUIRED)).toBe(REQUIRED[1]);
    expect(missingKey(strToVar('5'), REQUIRED)).toBe(REQUIRED[0]);
  });

  it('names none when a key holds null: `Dictionary::has` asks for the key alone', () => {
    expect(missingKey(strToVar('{ "name": null, "speed": null }'), REQUIRED)).toBeUndefined();
  });
});
