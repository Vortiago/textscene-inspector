import { describe, expect, it } from 'vitest';
import { HEADER_READING, readTag } from '../variant/tagReader.js';
import { hasBody, isTextResourceHeader, missingField, readTagFormat } from './textResourceTags.js';

describe('isTextResourceHeader', () => {
  it.each(['gd_scene', 'gd_resource'])('accepts [%s]', (name) => {
    expect(isTextResourceHeader(name)).toBe(true);
  });

  it.each(['node', 'GD_SCENE', ''])('refuses %j', (name) => {
    expect(isTextResourceHeader(name)).toBe(false);
  });
});

describe('readTagFormat', () => {
  it.each([
    ['format=3', 3],
    ['format=5.9', 5],
    ['format="5"', 5],
    ['format=null', null],
    ['', null],
  ])('reads %s as %s', (fields, expected) => {
    const content = `[gd_scene ${fields}]`;
    const tag = readTag(content, 0, 1, HEADER_READING)!;

    expect(readTagFormat(content, tag.fields)).toBe(expected);
  });
});

describe('missingField', () => {
  it.each([
    ['ext_resource', ['id'], 'path'],
    ['ext_resource', ['path', 'id'], 'type'],
    ['sub_resource', ['type'], 'id'],
    ['connection', ['from', 'to', 'signal'], 'method'],
  ])('names the first required field a [%s] with %j lacks', (type, keys, field) => {
    expect(missingField(type, keys)).toBe(field);
  });

  it('names none for a tag with every required field', () => {
    expect(missingField('ext_resource', ['path', 'type', 'id'])).toBeUndefined();
  });

  it('names none for a tag that requires no field', () => {
    expect(missingField('node', [])).toBeUndefined();
  });

  it('names none for a name on the object prototype', () => {
    expect(missingField('constructor', [])).toBeUndefined();
  });
});

describe('hasBody', () => {
  it.each(['node', 'sub_resource', 'resource'])('reads a body after [%s]', (type) => {
    expect(hasBody(type)).toBe(true);
  });

  it.each(['gd_scene', 'ext_resource', 'connection', 'editable'])('reads no body after [%s]', (type) => {
    expect(hasBody(type)).toBe(false);
  });
});
