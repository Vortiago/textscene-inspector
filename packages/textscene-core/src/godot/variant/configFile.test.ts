import { describe, expect, it } from 'vitest';
import { readConfigFile } from './configFile';

describe('readConfigFile', () => {
  it('gives each assignment under its heading, a string decoded and another value as written', () => {
    expect(readConfigFile('top=5\n[a]\n"k y" = "say \\"hi\\""\nv=Vector2(1, 2)\n')).toEqual({
      assignments: [
        { section: '', key: 'top', value: '5', written: '5' },
        { section: 'a', key: 'k y', value: 'say "hi"', written: '"say \\"hi\\""' },
        { section: 'a', key: 'v', value: 'Vector2(1, 2)', written: 'Vector2(1, 2)' },
      ],
    });
  });

  it('gives null for a Nil, and the text of the string "null"', () => {
    const values = readConfigFile('a=null\nb=nil\nc="null"').assignments.map(({ value }) => value);
    expect(values).toEqual([null, null, 'null']);
  });

  it('gives the text of a value from its first character to its last', () => {
    const { assignments } = readConfigFile('a= &"n;" b=null ; c\nd="two\nlines" e=nil');
    expect(assignments.map(({ written }) => written)).toEqual(['&"n;"', 'null', '"two\nlines"', 'nil']);
  });

  it('takes a comment out of a value, and none out of a string in it', () => {
    const [array] = readConfigFile('a=[1, ; one\n"b;\n;c" ; two\n]').assignments;
    expect(array?.value).toBe('[1, \n"b;\n;c" \n]');
  });

  it('strips each control character and space around a heading, and no other blank', () => {
    const sections = readConfigFile('[\t a ]\nk=1\n[\u00a0b]\nk=1').assignments.map(({ section }) => section);
    expect(sections).toEqual(['a', '\u00a0b']);
  });

  it('stops at a text Godot refuses, with its message and the line its parser stands on', () => {
    expect(readConfigFile('a=1\nb=[2,\n3 4]\nc=5')).toEqual({
      assignments: [{ section: '', key: 'a', value: '1', written: '1' }],
      refusal: { message: "Expected ','", line: 3 },
    });
  });

  it('reads no assignment from an empty text or a key with no value sign', () => {
    expect(readConfigFile('')).toEqual({ assignments: [] });
    expect(readConfigFile('; note\nkey')).toEqual({ assignments: [] });
  });
});
