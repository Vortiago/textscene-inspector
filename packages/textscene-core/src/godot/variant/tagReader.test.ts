import { describe, expect, it } from 'vitest';
import { HEADER_READING, keptField, readTag, SECTION_READING } from './tagReader';

describe('readTag', () => {
  it('reads a tag over several lines to its ], with each field and its line', () => {
    const text = '[node name="A"\ntype="Node2D"]\n';
    const tag = readTag(text, 0, 1, SECTION_READING);

    expect(tag).toEqual({
      name: 'node',
      fields: [
        { key: 'name', start: 11, end: 14, line: 1 },
        { key: 'type', start: 20, end: 28, line: 2 },
      ],
      end: text.indexOf(']') + 1,
      endLine: 2,
    });
  });

  it('refuses a nesting too deep for the call stack, where Godot 4.6.3 crashes from 11,000 levels', () => {
    const deep = '['.repeat(100_000) + '0' + ']'.repeat(100_000);
    expect(readTag(`[node name="A" x=${deep}]`, 0, 1, SECTION_READING)).toMatchObject({
      name: 'node',
      error: 'Nesting too deep',
    });
  });

  it('refuses a field with no value, with the message, code and line Godot gives', () => {
    expect(readTag('[node name="A"\ntype=]', 0, 4, SECTION_READING)).toMatchObject({
      name: 'node',
      error: "Expected value, got '']''",
      code: 'ERR_PARSE_ERROR',
      line: 5,
    });
  });

  it('gives a tag whose last number reads past the end of the text a corrupt file', () => {
    expect(readTag('[node x=1', 0, 1, SECTION_READING)).toMatchObject({
      error: "Unexpected EOF while parsing tag 'node'",
      code: 'ERR_FILE_CORRUPT',
    });
  });

  it('gives nothing at the end of the text', () => {
    expect(readTag('  \n', 0, 1, SECTION_READING)).toBeNull();
  });
});

describe('readTag with the header reading', () => {
  it('refuses a reference whose id is not a string, as a Resource() path is one', () => {
    expect(readTag('[gd_scene foo=ExtResource( 1 )]', 0, 1, HEADER_READING)).toMatchObject({
      error: 'Expected string as argument for Resource()',
    });
  });
});

describe('keptField', () => {
  const field = (key: string, start: number) => ({ key, start, end: start + 1, line: 1 });

  it('keeps the last field of a key, as the tag map does', () => {
    expect(keptField([field('format', 0), field('type', 2), field('format', 4)], 'format')?.start).toBe(4);
  });

  it('gives undefined for a key the tag has not read', () => {
    expect(keptField([field('type', 0)], 'format')).toBeUndefined();
  });

  it('gives undefined for a tag with no fields', () => {
    expect(keptField([], 'format')).toBeUndefined();
  });
});
