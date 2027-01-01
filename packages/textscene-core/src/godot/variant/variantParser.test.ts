/**
 * The one spelling of `variant_parser.cpp`'s constructor-call literals.
 *
 * The padded cases are the point: they are what eleven hand-written copies
 * disagreed about, and what a linter and three parsers answered differently.
 */

import { describe, expect, it } from 'vitest';
import {
  arrayElementType,
  arrayLiteralBody,
  isScriptType,
  NODE_PATH_LITERAL_RE,
  dictBoolField,
  dictCallField,
  dictKey,
  dictNumberEntries,
  dictStringField,
  fileEnumArgument,
  fileFloat32ArrayArgument,
  fileFloatArgument,
  fileInt32Argument,
  firstVariantInt32Argument,
  isNilLiteral,
  nodePathLiteral,
  packedArrayCallAnywhere,
  stringArrayBodies,
  variantShape,
} from './variantParser.js';
import { LINEAR_SCAN_CEILING_MS, msToRead, unclosedCalls } from '../testing/unclosedCalls.js';

// Each array is what Godot 4.6.3 prints for `Label.tab_stops` after it loads the text.
describe('fileFloat32ArrayArgument', () => {
  it.each([
    ['PackedFloat32Array(10, 20.5)', [10, 20.5]],
    ['[10.0, 20.5]', [10, 20.5]],
    ['Array[float]([10.0, 20.5])', [10, 20.5]],
    ['[10, 20,]', [10, 20]],
    ['[10, "20.5", true, null, Vector2(1, 2)]', [10, 20.5, 1, 0, 0]],
    ['Array[String](["10", "20"])', [10, 20]],
    ['PackedInt32Array(10, 20)', [10, 20]],
    ['PackedStringArray("10")', [10]],
    ['[0.1]', [Math.fround(0.1)]],
    ['[inf, inf_neg, nan]', [Infinity, -Infinity, NaN]],
  ])('reads %s as the floats the setter receives', (written, floats) => {
    expect(fileFloat32ArrayArgument(written)).toEqual(floats);
  });

  it.each(['[]', 'PackedFloat32Array()', 'Vector2(1, 2)', '"10"', '30', '{ "a": 1 }'])(
    'reads %s as an empty array',
    (written) => {
      expect(fileFloat32ArrayArgument(written)).toEqual([]);
    }
  );

  it('is undefined for an absent value and for text Godot cannot parse', () => {
    expect(fileFloat32ArrayArgument(undefined)).toBeUndefined();
    expect(fileFloat32ArrayArgument('PackedFloat32Array(10, oops)')).toBeUndefined();
  });
});

describe('fileFloatArgument', () => {
  it('narrows a valid single-precision setter argument', () => {
    expect(fileFloatArgument('0.123456789', 'firstVariantFloat32')).toBe(Math.fround(0.123456789));
  });

  it('rounds an integer directly to float32 while a FLOAT token passes through a double', () => {
    const aboveHalf = 2n ** 60n + 2n ** 36n + 1n;
    expect(fileFloatArgument(String(aboveHalf), 'firstVariantFloat32')).toBe(2 ** 60 + 2 ** 37);
    expect(fileFloatArgument(`-${aboveHalf}`, 'firstVariantFloat32')).toBe(-(2 ** 60 + 2 ** 37));
    expect(fileFloatArgument(`${aboveHalf}.0`, 'firstVariantFloat32')).toBe(2 ** 60);
    expect(fileFloatArgument(String(aboveHalf))).toBe(Number(aboveHalf));
  });

  it('refuses an invalid first Variant', () => {
    expect(fileFloatArgument('unknown', 'firstVariantFloat32')).toBeUndefined();
  });

  it('reads the first Variant for the single-precision setter', () => {
    expect(fileFloatArgument('0.5oops', 'firstVariantFloat32')).toBe(0.5);
    expect(fileFloatArgument('0.5oops')).toBeUndefined();
  });

  it('uses the file tokenizer’s whitespace rules when reading a first Variant', () => {
    expect(fileFloatArgument('\u00a00.5', 'firstVariantFloat32')).toBeUndefined();
  });
});

describe('fileEnumArgument', () => {
  it('casts a float through int64 before keeping its low 32 bits', () => {
    expect(fileEnumArgument('4294967297.0oops')).toBe(1);
    expect(fileEnumArgument('nan')).toBe(0);
  });

  it('returns unsigned bits for a negative value and keeps wide integer precision', () => {
    expect(fileEnumArgument('-1')).toBe(4294967295);
    expect(fileEnumArgument('9007199254740993oops')).toBe(1);
  });

  it('refuses an unreadable Variant', () => {
    expect(fileEnumArgument('unknown')).toBeUndefined();
  });
});

describe('firstVariantInt32Argument', () => {
  it('reads the first Variant and keeps wide integer precision', () => {
    expect(firstVariantInt32Argument('2oops')).toBe(2);
    expect(firstVariantInt32Argument('9007199254740993oops')).toBe(1);
    expect(firstVariantInt32Argument('false')).toBe(0);
  });

  it('casts a float directly to int32', () => {
    expect(firstVariantInt32Argument('4294967297.0oops')).toBe(-(2 ** 31));
  });

  it('refuses an invalid first Variant', () => {
    expect(firstVariantInt32Argument('unknown')).toBeUndefined();
  });
});

describe('fileInt32Argument', () => {
  it('refuses text after the number', () => {
    expect(fileInt32Argument('2oops')).toBeUndefined();
  });

  // Godot 4.6.3 stores each of these in the int property `settings/0/root_bone` of a CCDIK3D.
  it.each([
    ['1', 1],
    ['"1"', 1],
    ['true', 1],
    ['1.9', 1],
    ['-1.9', -1],
    ['"abc"', 0],
    ['[1]', 0],
    ['null', 0],
    ['4294967295', -1],
  ])('casts %s to %i', (text, expected) => {
    expect(fileInt32Argument(text)).toBe(expected);
  });

  it.each(['3e9', '-3e9', '2147483648.0', '1e20', 'inf', 'nan'])(
    'casts %s, a float outside int32, to the lowest int32',
    (text) => {
      expect(fileInt32Argument(text)).toBe(-(2 ** 31));
    }
  );

  it('gives undefined for a value that Godot cannot read (error case)', () => {
    expect(fileInt32Argument('Vector3(')).toBeUndefined();
  });
});

describe('nodePathLiteral', () => {
  it('reads the tight form Godot writes', () => {
    expect(nodePathLiteral('NodePath("../Body")')).toBe('../Body');
  });

  it.each([
    'NodePath ("../Body")',
    'NodePath( "../Body" )',
    'NodePath ( "../Body" )',
    'NodePath\t("../Body")',
  ])('reads the padded form Godot also loads: %s', (raw) => {
    // get_token discards any character <= 32 before a token
    // (variant_parser.cpp:415-417), so every one of these is one literal.
    expect(nodePathLiteral(raw)).toBe('../Body');
  });

  it('keeps an EMPTY path as an empty string, not as "not a NodePath"', () => {
    // An explicitly cleared key is a real serialised value. Null would give it
    // an absent key's default.
    expect(nodePathLiteral('NodePath("")')).toBe('');
  });

  it('returns null for a value that is not a NodePath literal', () => {
    expect(nodePathLiteral('&"spin"')).toBeNull();
    expect(nodePathLiteral('')).toBeNull();
  });

  // `variant.cpp:746-749`: `case NODE_PATH: valid[] = { STRING, NIL }`, and
  // `Variant::operator NodePath()` (`:2001`) builds the path from the STRING,
  // so a bare `"../Body"` in a NodePath slot loads as the same path. A
  // StringName is not in that list.
  it('reads a bare quoted string as the path the slot converts it to', () => {
    expect(nodePathLiteral('"../Body"')).toBe('../Body');
    expect(nodePathLiteral('""')).toBe('');
    expect(nodePathLiteral(' "Body" ')).toBe('Body');
    expect(nodePathLiteral('"a" junk "b"')).toBeNull();
  });

  it('does not span two literals, the hole a greedy `.*` left', () => {
    expect(nodePathLiteral('NodePath("a") junk NodePath("b")')).toBeNull();
  });

  it('keeps whitespace INSIDE the quotes, which is part of the path', () => {
    expect(nodePathLiteral('NodePath(" a ")')).toBe(' a ');
  });
});

describe('NODE_PATH_LITERAL_RE', () => {
  it('accepts whitespace around the call and inside its parentheses', () => {
    expect(NODE_PATH_LITERAL_RE.test('NodePath ( "../Body" )')).toBe(true);
  });

  it('rejects a literal embedded in a larger value (edge case)', () => {
    expect(NODE_PATH_LITERAL_RE.test('Array[NodePath]([NodePath("a")])')).toBe(false);
  });
});

describe('shared instances are stateless', () => {
  it('re-tests the same value without a `g` flag carrying lastIndex', () => {
    // A shared `g` regex would answer true, then false, then true.
    for (let i = 0; i < 3; i++) {
      expect(NODE_PATH_LITERAL_RE.test('NodePath("a")')).toBe(true);
    }
  });
});

describe('the NIL literal', () => {
  it('takes both spellings the parser reads through one arm', () => {
    // `variant_parser.cpp:699`: `} else if (id == "null" || id == "nil") {`
    expect(isNilLiteral('null')).toBe(true);
    expect(isNilLiteral('nil')).toBe(true);
  });

  it('tolerates the padding the tokenizer discards', () => {
    expect(isNilLiteral('  null ')).toBe(true);
    expect(isNilLiteral('\tnil')).toBe(true);
  });

  it('is a WHOLE value, so a composite argument is still a parse error', () => {
    // `stor_fix` (`variant_parser.cpp:149-159`) knows only inf/-inf/inf_neg/nan,
    // so `Vector2(nil, 0)` is a real ERR_PARSE_ERROR and must not read as NIL.
    expect(isNilLiteral('Vector2(nil, 0)')).toBe(false);
    expect(isNilLiteral('nil,')).toBe(false);
    expect(isNilLiteral('nullptr')).toBe(false);
    expect(isNilLiteral('nils')).toBe(false);
    expect(isNilLiteral('NULL')).toBe(false);
    expect(isNilLiteral('')).toBe(false);
  });
});

describe('dictCallField', () => {
  it('reads the body of the call a Dictionary key holds, as Godot writes it', () => {
    const readCells = dictCallField('cells', 'PackedInt32Array');
    expect(readCells('{ "cells": PackedInt32Array(0, 0, 1) }')).toBe('0, 0, 1');
    expect(dictCallField('aabb', 'AABB')('{ "aabb": AABB(-1, -1, 1, 2, 2, 0) }')).toBe('-1, -1, 1, 2, 2, 0');
  });

  it('tolerates the padding the tokenizer discards around the colon and the paren', () => {
    // get_token discards any character <= 32 before a token (variant_parser.cpp:415-417).
    const readTimes = dictCallField('times', 'PackedFloat32Array');
    expect(readTimes('"times" :\tPackedFloat32Array ( 0, 1 )')).toBe(' 0, 1 ');
  });

  it('reads nothing for another key, another type or another value kind', () => {
    const readCells = dictCallField('cells', 'PackedInt32Array');
    expect(readCells('{ "octants": PackedInt32Array(1) }')).toBeNull();
    expect(readCells('{ "cells": PackedFloat32Array(1) }')).toBeNull();
    expect(readCells('{ "cells": [1, 2, 3] }')).toBeNull();
  });

  it('reads nothing for a call that never closes (edge case)', () => {
    expect(dictCallField('cells', 'PackedInt32Array')('{ "cells": PackedInt32Array(0, 0, 1 }')).toBeNull();
  });

  it('keeps an empty call as an empty body, not as no match', () => {
    expect(dictCallField('cells', 'PackedInt32Array')('{ "cells": PackedInt32Array() }')).toBe('');
  });

  it('reads a crafted value of unclosed calls in linear time (edge case)', () => {
    const value = unclosedCalls('"cells":PackedInt32Array(');
    const readCells = dictCallField('cells', 'PackedInt32Array');
    expect(readCells(value)).toBeNull();
    expect(msToRead(readCells, value)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });

  it('reads the same call body as packedArrayCallAnywhere, so the two cannot drift', () => {
    const value = '{ "times": PackedFloat32Array ( 0.5, 1 ), "transitions": PackedFloat32Array(1, 1) }';
    expect(dictCallField('times', 'PackedFloat32Array')(value)).toBe(
      packedArrayCallAnywhere('PackedFloat32Array').first(value)
    );
  });
});

describe('packedArrayCallAnywhere', () => {
  const calls = packedArrayCallAnywhere('PackedInt32Array');

  it('reads the first body and every body, in order', () => {
    const value = '[PackedInt32Array(2, 1, 3), PackedInt32Array ( 3, 1, 0 ), PackedInt32Array()]';
    expect(calls.first(value)).toBe('2, 1, 3');
    expect(calls.all(value)).toEqual(['2, 1, 3', ' 3, 1, 0 ', '']);
  });

  it('reads nothing for another type or a value with no call', () => {
    expect(calls.first('[PackedFloat32Array(1)]')).toBeNull();
    expect(calls.all('[[0, 1, 2]]')).toEqual([]);
  });

  it('stops at the first call that never closes (edge case)', () => {
    expect(calls.all('[PackedInt32Array(1), PackedInt32Array(2]')).toEqual(['1']);
    expect(calls.first('PackedInt32Array(1')).toBeNull();
  });

  it('ends a body at its first `)`, an inner opener included (edge case)', () => {
    expect(calls.all('[PackedInt32Array(2, PackedInt32Array(3), 4)]')).toEqual(['2, PackedInt32Array(3']);
  });

  it('reads a crafted value of unclosed calls in linear time (edge case)', () => {
    const value = unclosedCalls('PackedInt32Array(');
    expect(calls.all(value)).toEqual([]);
    expect(msToRead(calls.all, value)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });
});

describe('dictStringField', () => {
  it('reads the whole literal a Dictionary key holds, quotes included', () => {
    expect(dictStringField('name').exec('{ "format": 1, "name": "Body" }')?.[1]).toBe('"Body"');
  });

  it('keeps a StringName or @ sigil inside the capture, for the unquote to strip', () => {
    expect(dictStringField('name').exec('{ "name": &"walk", "speed": 5.0 }')?.[1]).toBe('&"walk"');
    expect(dictStringField('name').exec('{ "name": @"walk" }')?.[1]).toBe('@"walk"');
  });

  it('runs past an escaped quote', () => {
    expect(dictStringField('name').exec('{ "name": "say \\"hi\\"", "format": 1 }')?.[1]).toBe(
      '"say \\"hi\\""'
    );
  });

  it('tolerates the padding the tokenizer discards', () => {
    expect(dictStringField('to_node').exec('{ "to_node" :\t&"B" \n}')?.[1]).toBe('&"B"');
  });

  it('matches nothing for another key, a value that is no string, or text after the literal', () => {
    const name = dictStringField('name');
    expect(name.exec('{ "surface_name": 1, "names": "a" }')).toBeNull();
    expect(name.exec('{ "name": 1 }')).toBeNull();
    expect(name.exec('{ "name": "a" "b" }')).toBeNull();
  });
});

describe('variantShape', () => {
  it.each([
    ['PackedVector2Array(0, 0)', 'call'],
    ['Vector2 ( 1, 2 )', 'call'],
    ['"a"', 'string'],
    ['&"a"', 'string'],
    ['1.5', 'number'],
    ['-2', 'number'],
    ['inf', 'number'],
    ['true', 'bool'],
    ['null', 'nil'],
    ['[1]', 'array'],
    ['Array[int]([1])', 'array'],
    ['{}', 'dictionary'],
    ['{"a": 1}', 'dictionary'],
    ['Dictionary[StringName, Variant]({"a": 1})', 'dictionary'],
    ['Dictionary[String, ExtResource("1_a")]({})', 'dictionary'],
  ] as const)('names %s a %s', (text, shape) => {
    expect(variantShape(text)).toBe(shape);
  });

  // `parse_value` refuses a bare identifier it has no branch for
  // (variant_parser.cpp:1619), and an array it opens must close (:1648-1651).
  it.each(['foo', 'Vector2(1, 2', '"unterminated', '[1', '', '1 2'])('names no Variant for %j', (text) => {
    expect(variantShape(text)).toBeNull();
  });
});

describe('stringArrayBodies', () => {
  it('reads the element bodies of each of the three spellings, escapes as written', () => {
    expect(stringArrayBodies('PackedStringArray("a", "b\\"c")')).toEqual(['a', 'b\\"c']);
    expect(stringArrayBodies('Array[String](["a", "b"])')).toEqual(['a', 'b']);
    expect(stringArrayBodies('["a", "b"]')).toEqual(['a', 'b']);
  });

  it('reads an empty list as no elements', () => {
    expect(stringArrayBodies('PackedStringArray()')).toEqual([]);
  });

  it('is null for a list that holds a non-string element', () => {
    expect(stringArrayBodies('["a", 5]')).toBeNull();
  });

  it('reads a multi-line bare list whose closing line keeps trailing blanks', () => {
    expect(stringArrayBodies('[\n"a",\n"b"\n]   ')).toEqual(['a', 'b']);
  });

  it('is null for a value that is no string-array spelling', () => {
    expect(stringArrayBodies('Array[int]([1])')).toBeNull();
    expect(stringArrayBodies('"a"')).toBeNull();
  });
});

describe('dictKey', () => {
  it('finds a key whatever its value', () => {
    expect(dictKey('points').test('{\n"points": PackedVector3Array()\n}')).toBe(true);
  });

  it('finds no key the Dictionary lacks (error case)', () => {
    expect(dictKey('bsp').test('{ "bounds": AABB(0, 0, 0, 1, 1, 1) }')).toBe(false);
  });

  it('finds a key with blanks before its colon, as the tokenizer skips them (edge case)', () => {
    expect(dictKey('sh').test('{ "sh" \t: PackedColorArray() }')).toBe(true);
  });
});

describe('dictBoolField', () => {
  it.each([
    ['true', '{\n"loop": true,\n"speed": 5.0\n}'],
    ['false', '{ "loop": false }'],
    ['1', '{ "loop": 1 }'],
    ['0.0', '{ "loop": 0.0 }'],
  ])('reads %s', (spelling, dictionary) => {
    expect(dictBoolField('loop').exec(dictionary)?.[1]).toBe(spelling);
  });

  it('reads a value after blanks around the colon, as the tokenizer skips them (edge case)', () => {
    expect(dictBoolField('mipmaps').exec('{ "mipmaps" \t:\ttrue }')?.[1]).toBe('true');
  });

  it('reads no other value, nor another key (error case)', () => {
    expect(dictBoolField('loop').exec('{ "looped": true }')).toBeNull();
    expect(dictBoolField('loop').exec('{ "loop": trueish }')).toBeNull();
    expect(dictBoolField('loop').exec('{ "loop": "yes" }')).toBeNull();
  });
});

describe('dictNumberEntries', () => {
  it('reads int, string and sigil keys with the double each value converts to (variant.h:380-396)', () => {
    const body = `{
2003265652: 700.0,
"custom_MONO": 1,
&"opsz": null,
@"slnt": true,
"ital": "0.5x"
}`;

    expect(dictNumberEntries(body)).toEqual([
      [2003265652, 700],
      ['custom_MONO', 1],
      ['opsz', 0],
      ['slnt', 1],
      ['ital', 0.5],
    ]);
  });

  it('reads an overflowing string value as the infinity of its sign (ustring.cpp:2680)', () => {
    expect(dictNumberEntries('{ "a": "1e400", &"b": "-1e400" }')).toEqual([
      ['a', Infinity],
      ['b', -Infinity],
    ]);
  });

  it('reads a value of another type as 0 and skips an entry with another kind of key (edge case)', () => {
    expect(dictNumberEntries('{ "a": [1, 2], 1.5: 3, "b": { 4: 5 }, 7: 8 }')).toEqual([
      ['a', 0],
      ['b', 0],
      [7, 8],
    ]);
  });

  it('reads an empty Dictionary and one with a trailing comma, and refuses text that is no Dictionary (error case)', () => {
    expect(dictNumberEntries('{}')).toEqual([]);
    expect(dictNumberEntries('{ 1: 2, }')).toEqual([[1, 2]]);
    expect(dictNumberEntries('[1, 2]')).toBeNull();
  });
});

describe('arrayLiteralBody', () => {
  it.each([
    ['[1, 2]', '1, 2'],
    ['Array[int]([1, 2])', '1, 2'],
    ['Array [\nint\n] (\n[1, 2]\n)', '1, 2'],
    ['Array[ExtResource("1")]([[]])', '[]'],
    ['[]', ''],
  ])('reads the elements of %j', (literal, body) => {
    expect(arrayLiteralBody(literal)).toBe(body);
  });

  it('is null for a value that is no array', () => {
    expect(arrayLiteralBody('Vector2(1, 2)')).toBeNull();
    expect(arrayLiteralBody('Array[int](1, 2)')).toBeNull();
  });
});

describe('arrayElementType', () => {
  it.each([
    ['Array[int]([])', 'int'],
    ['Array[ Texture2D ]([null])', 'Texture2D'],
    ['Array[ExtResource("1")]([])', 'ExtResource("1")'],
  ])('reads the type of %s', (literal, type) => {
    expect(arrayElementType(literal)).toBe(type);
  });

  it('is null for a bare array and for text that is no array', () => {
    expect(arrayElementType('[1, 2]')).toBeNull();
    expect(arrayElementType('5')).toBeNull();
  });

  it('is null for a class Godot does not know, whose array it leaves untyped', () => {
    expect(arrayElementType('Array[Nonexistent]([])')).toBeNull();
  });
});

describe('isScriptType', () => {
  it('is true for each call that names a resource', () => {
    expect(isScriptType('ExtResource("1")')).toBe(true);
    expect(isScriptType('SubResource("1")')).toBe(true);
    expect(isScriptType('Resource("res://item.gd")')).toBe(true);
  });

  it('is true for a call with a space before its parenthesis', () => {
    expect(isScriptType('SubResource ( "1" )')).toBe(true);
  });

  // variant_parser.cpp:1361-1365
  it('is false for a class name, the class Resource included', () => {
    expect(isScriptType('Texture2D')).toBe(false);
    expect(isScriptType('Resource')).toBe(false);
  });
});
