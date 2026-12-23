import { describe, expect, it } from 'vitest';
import { readVariant, strToVar, ValueReader, variantEnd } from './strToVar';
import { isEscapedNewline, Tokens } from './tokens';
import { ParseError } from './parseError';
import { varToStr } from './varToStr';
import { stringify } from './variantStringify';
import { VARIANT_TYPE as T } from './variantType';

// Each expected text is what Godot 4.6.3 prints for `var_to_str(str_to_var(input))`.
const roundTrip = (input: string) => varToStr(strToVar(input));

describe('strToVar', () => {
  it("stops a value that opens with a refused token with the token's own message", () => {
    expect(readVariant('"abc')).toEqual({ error: 'Unterminated string' });
  });

  it('reads a vector and writes its components in the canonical spelling', () => {
    expect(roundTrip('Vector3(0.1, -0, 1e20)')).toBe('Vector3(0.1, 0, 1e+20)');
  });

  it('stores a real component as a float32', () => {
    expect(strToVar('Vector2(0.1, 2)')).toEqual({ type: T.VECTOR2, value: [Math.fround(0.1), 2] });
  });

  it('reads integer vectors, transforms and projections', () => {
    expect(roundTrip('Vector2i(3, -4)')).toBe('Vector2i(3, -4)');
    expect(roundTrip('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.5, 2, 3)')).toBe(
      'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.5, 2, 3)'
    );
    expect(roundTrip('Quaternion(0, 0, 0.7071068, 0.7071068)')).toBe(
      'Quaternion(0, 0, 0.7071068, 0.7071068)'
    );
  });

  it('narrows non-finite values at the constructor component width on x86', () => {
    expect(roundTrip('Vector2i(inf, nan)')).toBe('Vector2i(-2147483648, -2147483648)');
    expect(roundTrip('PackedByteArray(inf)')).toBe('PackedByteArray(0)');
  });

  it.each([
    ['257.0, -1.0, 2147483647.0', '1, 255, 255'],
    ['2147483649.0, 4294967295.0, 4294967297.0, 1e18, 1e30', '0, 0, 0, 0, 0'],
    ['-2147483647.0, -2147483649.0', '1, 0'],
    ['2147483649, 4294967297, -4294967295', '1, 1, 1'],
  ])('narrows the bytes %s through int32 where they are floats', (written, stored) => {
    expect(roundTrip(`PackedByteArray(${written})`)).toBe(`PackedByteArray(${stored})`);
  });

  // Godot 4.6.3 gives `1 / inf` for the first element, so it holds no negative zero.
  it('casts a fraction between -1 and 0 to a plain zero in an int64 array', () => {
    expect(strToVar('PackedInt64Array(-0.5, 1.9)')).toMatchObject({ value: [0, 1] });
  });

  it('reads strings, string names and node paths with their escapes', () => {
    expect(roundTrip('"tab\\there \\"q\\" é"')).toBe('"tab\there \\"q\\" é"');
    expect(roundTrip('&"name"')).toBe('&"name"');
    expect(roundTrip('NodePath("a/b:c")')).toBe('NodePath("a/b:c")');
  });

  it.each([
    ['a::b', ''],
    [':', ''],
    ['a//b///:c:', 'a/b:c'],
    ['//:property', '/:property'],
    [':property:sub', ':property:sub'],
    ['./a/../b', './a/../b'],
  ])('stores the names and subnames of NodePath("%s")', (path, stored) => {
    expect(strToVar(`NodePath("${path}")`)).toEqual({ type: T.NODE_PATH, value: stored });
  });

  it('keeps a character past U+FFFF whole in a string with an escape', () => {
    expect(strToVar('"😀\\n"')).toEqual({ type: T.STRING, value: '😀\n' });
    expect(strToVar('"\\😀"')).toEqual({ type: T.STRING, value: '😀' });
  });

  // `append_utf8` reads each byte of a sequence the end cuts off as its own U+FFFD (ustring.cpp:1847).
  it('reads each byte of a UTF-8 sequence the string end cuts off as one U+FFFD', () => {
    expect(strToVar('"\\u00E2\\u0082"')).toEqual({ type: T.STRING, value: '��' });
    expect(strToVar('"\\u00F0\\u009F\\u0098"')).toEqual({ type: T.STRING, value: '�'.repeat(3) });
    expect(strToVar('"\\u00E2\\u0082x"')).toEqual({ type: T.STRING, value: '�x' });
  });

  it('drops a BOM that opens a string, as the UTF-8 re-read does', () => {
    expect(strToVar('"﻿a"')).toEqual({ type: T.STRING, value: 'a' });
    expect(strToVar('"﻿a\\n"')).toEqual({ type: T.STRING, value: 'a\n' });
  });

  it('writes a dictionary with its keys sorted, numbers before strings', () => {
    expect(roundTrip('{"b": 1, "a": 2, 3: 4}')).toBe('{\n3: 4,\n"a": 2,\n"b": 1\n}');
  });

  it('keeps the element type of a typed array and dictionary', () => {
    expect(roundTrip('Array[int]([1, 2])')).toBe('Array[int]([1, 2])');
    expect(roundTrip('Dictionary[String, int]({"a": 1})')).toBe('Dictionary[String, int]({\n"a": 1\n})');
  });

  // variant_parser.cpp:1237, :1283, :1371
  it.each(['Variant', 'NoSuchClass'])('leaves a side typed %s, which is no class, untyped', (name) => {
    expect(roundTrip(`Array[${name}]([1, "a"])`)).toBe('[1, "a"]');
    expect(roundTrip(`Dictionary[${name}, ${name}]({"a": 1})`)).toBe('{\n"a": 1\n}');
    expect(strToVar(`Dictionary[String, ${name}]({"a": 1})`)).toEqual({
      type: T.DICTIONARY,
      entries: [
        [
          { type: T.STRING, value: 'a' },
          { type: T.INT, value: 1 },
        ],
      ],
      keyType: { builtin: T.STRING },
    });
  });

  it('drops an element that is no object from an array of a class', () => {
    expect(roundTrip('Array[Node]([1])')).toBe('Array[Node]([])');
  });

  it('reads an object of any class where the caller names none, as an extension can add it', () => {
    expect(readVariant('Object(ExtensionClass,"a":1)')).toHaveProperty('value');
  });

  it('writes a packed byte array as a list of bytes, whichever form it read', () => {
    expect(roundTrip('PackedByteArray("AQID")')).toBe('PackedByteArray(1, 2, 3)');
  });

  it('writes a float with its point and the named numbers by name', () => {
    expect(['1.0', '-0.0', '123456789012', 'inf', 'nan', '1e-7'].map(roundTrip)).toEqual([
      '1.0',
      '0.0',
      '123456789012',
      'inf',
      'nan',
      '1e-07',
    ]);
  });

  it.each([
    'inf_neg',
    'Vector2(inf_neg, inf)',
    'Color(inf_neg, 0, nan, 1)',
    'Plane(inf_neg, 0, 0, inf_neg)',
    'PackedFloat32Array(inf_neg, 1)',
    'PackedFloat64Array(inf_neg, inf, nan)',
    'PackedVector2Array(inf_neg, 0)',
    '[inf_neg]',
    '{\ninf_neg: inf_neg\n}',
  ])('writes the negative infinity of %s in the compatible spelling', (written) => {
    expect(roundTrip(written)).toBe(written);
  });

  it('reads a colour that runs to the end of the text as the end, so the text is not a value', () => {
    expect(readVariant('#ff8000')).toHaveProperty('error');
    expect(strToVar('[#ff8000]')).toEqual({
      type: T.ARRAY,
      elements: [{ type: T.COLOR, value: [1, Math.fround(128 / 255), 0, 1] }],
    });
  });

  it('answers null for text that is not a value', () => {
    expect(strToVar('Vector3(1, 2')).toEqual({ type: T.NIL });
    expect(readVariant('Vector3(1, 2')).toEqual({ error: expect.any(String) });
  });

  it('refuses an object of a class that does not exist', () => {
    expect(readVariant('Object(NoSuchClass,"a":1)', { classExists: () => false })).toHaveProperty('error');
  });
});

describe('Tokens', () => {
  const lineOfSecondToken = (text: string) => {
    const tokens = new Tokens(text);
    tokens.next();
    tokens.next();
    return tokens.tokenStart.line;
  };

  it('counts a newline read as white space', () => {
    expect(lineOfSecondToken('a\n\nb')).toBe(3);
  });

  it('counts the newline that ends a comment', () => {
    expect(lineOfSecondToken('a ; note\nb')).toBe(2);
  });

  it('skips a newline a string escapes, as the string counter does', () => {
    expect(lineOfSecondToken('"x\\\ny" b')).toBe(1);
  });

  it('counts a newline inside a string that no backslash escapes', () => {
    expect(lineOfSecondToken('"x\ny" b')).toBe(2);
  });

  it('reads a NUL as the end of the stream', () => {
    expect(new Tokens('\0a').next()).toEqual({ kind: 'eof' });
  });

  it('refuses a string a NUL cuts, as Godot does', () => {
    expect(new Tokens('"a\0b"').next()).toEqual({ kind: 'error', message: 'Unterminated string' });
    expect(new Tokens('"a\\\0b"').next()).toEqual({ kind: 'error', message: 'Unterminated string' });
  });

  it('drops the NUL that ends a word, a number or a colour, as `saved` holds none', () => {
    const second = (text: string) => {
      const tokens = new Tokens(text);
      tokens.next();
      return tokens.next();
    };
    expect(second('a\0b')).toEqual({ kind: 'identifier', text: 'b' });
    expect(second('1\0b')).toEqual({ kind: 'identifier', text: 'b' });
    expect(second('#fff\0b')).toEqual({ kind: 'identifier', text: 'b' });
    expect(second('"a"\0b')).toEqual({ kind: 'eof' });
  });

  it('refuses a hex escape a NUL cuts as an unterminated string (variant_parser.cpp:321)', () => {
    expect(new Tokens('"\\u00\0a"').next()).toEqual({ kind: 'error', message: 'Unterminated string' });
  });

  it('is not at the end before a read finds it', () => {
    const tokens = new Tokens('a');
    expect(tokens.isEof).toBe(false);
    tokens.next();
    expect(tokens.next()).toEqual({ kind: 'eof' });
    expect(tokens.isEof).toBe(true);
  });
});

describe('readVariant', () => {
  it('refuses a value nested past the call stack, a depth where Godot crashes', () => {
    expect(readVariant(`${'['.repeat(100_000)}0${']'.repeat(100_000)}`)).toEqual({
      error: 'Nesting too deep',
    });
  });
});

describe('variantEnd', () => {
  it('ends past the first value, before the text after it', () => {
    expect(variantEnd('{ "a": [1] } [node]', {})).toBe(12);
  });

  it('gives null where the value does not parse', () => {
    expect(variantEnd('Vector2(1, ', {})).toBeNull();
  });

  it('gives null for a value nested past the call stack, a depth where Godot crashes', () => {
    expect(variantEnd(`${'['.repeat(100_000)}0${']'.repeat(100_000)} [node]`, {})).toBeNull();
  });

  it('ends a string over two lines at the text length', () => {
    expect(variantEnd('"a\nb"', {})).toBe(5);
  });
});

describe('isEscapedNewline', () => {
  it('is true after an odd run of backslashes', () => {
    expect(isEscapedNewline('"a\\\\\\\n', 5)).toBe(true);
  });

  it('is false after an even run of backslashes', () => {
    expect(isEscapedNewline('"a\\\\\n', 4)).toBe(false);
  });

  it('counts a run that starts the text', () => {
    expect(isEscapedNewline('\\\n', 1)).toBe(true);
  });

  it('is false where a carriage return sits between the backslash and the newline', () => {
    expect(isEscapedNewline('"a\\\r\n', 4)).toBe(false);
  });
});

describe('ValueReader', () => {
  const valueOf = (text: string) => {
    const tokens = new Tokens(text);
    return new ValueReader(tokens, {}).value(tokens.next());
  };

  it('reads a value from the token it is given', () => {
    expect(valueOf('5')).toEqual(strToVar('5'));
  });

  it('throws a ParseError for a value Godot refuses', () => {
    expect(() => valueOf('[1 2]')).toThrow(ParseError);
  });

  it('leaves the tokens just past the value it read', () => {
    const tokens = new Tokens('[1] x');
    new ValueReader(tokens, {}).value(tokens.next());
    expect(tokens.next()).toEqual({ kind: 'identifier', text: 'x' });
  });

  // Each expected text is what Godot 4.6.3 prints for `str()` of the value loaded from a .tres.
  it.each([
    ['{"a": 1, "a": 2}', '{ "a": 2 }'],
    ['{1: "x", 2: "y", 1: "z"}', '{ 1: "z", 2: "y" }'],
    ['{"a": 1, &"a": 2}', '{ "a": 2 }'],
    ['{1: 1, 1.0: 2}', '{ 1: 1, 1.0: 2 }'],
    ['{1: 1, true: 2}', '{ 1: 1, true: 2 }'],
    ['{0.0: 1, -0.0: 2}', '{ 0.0: 2 }'],
    ['{nan: 1, nan: 2, inf: 3, inf: 4}', '{ nan: 2, inf: 4 }'],
    ['{[1]: 1, [1]: 2}', '{ [1]: 2 }'],
    ['{{"k": 1}: 1, {"k": 1}: 2}', '{ { "k": 1 }: 2 }'],
    ['{"b": {"a": 1, "a": 2}}', '{ "b": { "a": 2 } }'],
    ['Array[int]([1.2])', '[1]'],
    ['Array[int]([1.7, -1.7, 2])', '[1, -1, 2]'],
    ['Array[int]([true])', '[1]'],
    ['Array[int]([nan, 1e300])', '[-9223372036854775808, -9223372036854775808]'],
    ['Array[int]([4611686018427387904.0])', '[4611686018427387904]'],
    ['Array[int](["x"])', '[]'],
    ['Array[float]([1, 2])', '[1.0, 2.0]'],
    ['Array[String]([&"a"])', '["a"]'],
    ['Array[Array]([[1]])', '[[1]]'],
    ['[Array[int]([1.5])]', '[[1]]'],
    ['Dictionary[int, String]({1: "a", 1.0: "b"})', '{ 1: "b" }'],
    ['Dictionary[int, int]({1.5: 2.5})', '{ 1: 2 }'],
    ['Vector2i(9007199254740993, 0)', '(1, 0)'],
    ['Vector2i(6.1e-, 1e-320)', '(61, 0)'],
    ['PackedByteArray(6.1e-)', '[61]'],
    ['RID(6.1e-)', 'RID(61)'],
    ['RID(1e30)', 'RID(0)'],
    ['RID(0e999)', 'RID(-9223372036854775808)'],
    ['PackedByteArray(9007199254740993)', '[1]'],
    ['PackedInt64Array(9223372036854775807)', '[9223372036854775807]'],
  ])('stores %s as the loader assigns it', (input, printed) => {
    expect(stringify(strToVar(input))).toBe(printed);
  });
});
