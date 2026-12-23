/**
 * `v.arrayLiteral`: which typed `Array[T]([…])` values load depends on the setter.
 * A `const Array &` setter keeps any array (`array.cpp:217-227`), so the untyped
 * combinator takes every wrapper and cites nothing. A typed slot refuses another
 * element type, and the call site cites where: `Array::assign`
 * (`array.cpp:275-277`) behind a `TypedArray<T>` setter, or only the
 * `PROPERTY_HINT_ARRAY_TYPE` behind a bare one. What the serialiser emits
 * (`Array::is_typed()`, variant_parser.cpp:2341-2344) never bounds the loader.
 */

import { describe, expect, it } from 'vitest';
import { v, arrayLiteralElements } from './v.js';
import { expectAccepted, expectError, expectWarning } from '../testing/validatorCheck.js';

const untyped = v.arrayLiteral('st_args');
const enforced = v.arrayLiteral('connections', { typedAs: 'Dictionary', enforced: 'array.cpp:275-277' });
const images = v.arrayLiteral('_images', { typedAs: 'Image', enforced: 'image_texture.cpp:278' });
const hinted = v.arrayLiteral('custom_effects', {
  typedAs: 'RichTextEffect',
  hinted: 'rich_text_label.cpp:7773',
});

describe('v.arrayLiteral (untyped)', () => {
  it.each([
    ['the empty array Godot writes as the default', '[]'],
    ['a populated array', '[1, 2, 3]'],
    ['a nested array', '[[1], [2]]'],
    ['an array spanning lines', '[\n  1,\n  2\n]'],
    ['a typed wrapper, which the setter keeps as it is', 'Array[String]([])'],
    ['a typed wrapper with elements', 'Array[int]([0, 4, 2, 4])'],
  ])('accepts %s', (_label, value) => {
    expect(untyped('st_args', value, 1)).toBeNull();
  });

  it.each([
    ['a bare word', 'nope'],
    ['a number', '5'],
    ['a dictionary literal', '{}'],
    ['an unclosed bracket', '[1, 2'],
    ['a wrapper around no array', 'Array[int](5)'],
  ])('rejects %s', (_label, value) => {
    const error = untyped('st_args', value, 1);
    expect(error).toBeAtTier('error');
    expect(error!.code).toBe('INVALID_ST_ARGS_FORMAT');
  });

  it('advertises the wrapper without naming one element type', () => {
    expect(untyped.accepts).toBe('Array literal ([...] or Array[T]([...]))');
  });

  it('is format-only: it refuses only text the tokenizer cannot read as an Array', () => {
    expect(untyped.formatOnly).toBe(true);
    expect(untyped.grounding).toBeUndefined();
  });
});

describe('v.arrayLiteral (typed, enforced by the setter)', () => {
  it('accepts the wrapper naming its own element type, and the bare form', () => {
    // TypedArray<T>(const Array &) assigns an untyped array (typed_array.h:43-49).
    expect(enforced('connections', 'Array[Dictionary]([])', 1)).toBeNull();
    expect(enforced('connections', '[]', 1)).toBeNull();
  });

  it('errors on a wrapper naming a different element type', () => {
    const error = enforced('connections', 'Array[int]([1])', 1);
    expect(error).toBeAtTier('error');
    expect(error!.code).toBe('INVALID_CONNECTIONS_VALUE');
    expect(error!.message).toContain('array.cpp:275-277');
  });

  it('errors on an element of the bare form that converts to no Dictionary (array.cpp:260-261)', () => {
    expectError(enforced('connections', '[{}, 5]', 1), 'got int at index 1', 'array.cpp:275-277');
    expectError(enforced('connections', '[null]', 1), 'got Nil at index 0');
    expectAccepted(enforced('connections', '[{}, { "from_port": 0 }]', 1));
  });

  it('takes any resource reference as an object element, and null (array.cpp:237)', () => {
    expectAccepted(images('_images', '[SubResource("1"), ExtResource("2"), null]', 1));
    expectError(images('_images', '[SubResource("1"), "a"]', 1), 'got String at index 1');
  });

  it('takes a wrapper that converts strictly to the builtin element type (array.cpp:267)', () => {
    const floats = v.arrayLiteral('weights', { typedAs: 'float', enforced: 'array.cpp:267' });
    expectAccepted(floats('weights', 'Array[int]([1])', 1));
    expectError(floats('weights', 'Array[String](["1"])', 1), 'Array[String]');
  });

  // Godot 4.6.3 keeps the array where the script extends the element class, and only its own file says so.
  it.each(['Array[ExtResource("1")]([SubResource("2"), null])', 'Array[SubResource("1")]([])'])(
    'takes %s in an object slot, whose script may extend the element class',
    (literal) => {
      expectAccepted(images('_images', literal, 1));
    }
  );

  it('errors on an element of a script wrapper that is no object (array.cpp:237)', () => {
    expectError(images('_images', 'Array[ExtResource("1")]([5])', 1), 'got int at index 0');
  });

  it('errors on a script wrapper in a builtin slot, whatever the script extends (array.cpp:244-245)', () => {
    expectError(enforced('connections', 'Array[ExtResource("1")]([])', 1), 'Array[ExtResource("1")]');
  });

  it('leaves the elements to decide for a wrapper class Godot does not know (variant_parser.cpp:1371)', () => {
    expectAccepted(images('_images', 'Array[Nonexistent]([SubResource("1")])', 1));
    expectAccepted(enforced('connections', 'Array[Nonexistent]([{}])', 1));
    expectError(images('_images', 'Array[Nonexistent]([5])', 1), 'got int at index 0');
  });

  it('errors on a wrapper of an unrelated class, even an empty one (array.cpp:244-245)', () => {
    expectError(images('_images', 'Array[Node]([])', 1), 'Array[Node]');
  });

  it('still errors on a value that is no array at all, as a format error', () => {
    expect(enforced('connections', '{}', 1)?.code).toBe('INVALID_CONNECTIONS_FORMAT');
  });

  it('carries its citation instead of the format-only claim', () => {
    expect(enforced.grounding).toEqual({ kind: 'enforced', cite: 'array.cpp:275-277' });
    expect(enforced.formatOnly).toBeUndefined();
    expect(enforced.accepts).toBe('Array literal ([...] or Array[Dictionary]([...]))');
  });
});

describe('v.arrayLiteral (typed, stated by the hint only)', () => {
  it('warns on a wrapper naming a different element type, which the bare setter stores', () => {
    const report = hinted('custom_effects', 'Array[Dictionary]([])', 1);
    expectWarning(report, 'rich_text_label.cpp:7773');
  });

  it('says nothing on a bare element of another type, which the bare setter stores', () => {
    expectAccepted(hinted('custom_effects', '[5]', 1));
  });

  it('says nothing on a script wrapper, whose script may extend the element class', () => {
    expectAccepted(hinted('custom_effects', 'Array[ExtResource("1")]([SubResource("2")])', 1));
  });

  it('says nothing on a wrapper class Godot does not know, which it stores untyped', () => {
    expectAccepted(hinted('custom_effects', 'Array[Nonexistent]([5])', 1));
  });

  it('accepts its own element type', () => {
    expect(hinted('custom_effects', 'Array[RichTextEffect]([])', 1)).toBeNull();
  });

  it('carries the hinted grounding', () => {
    expect(hinted.grounding).toEqual({ kind: 'hinted', cite: 'rich_text_label.cpp:7773' });
    expect(hinted.formatOnly).toBeUndefined();
  });
});

describe('v.arrayLiteral (typed) signature', () => {
  it('requires a citation for the element-type refusal', () => {
    // @ts-expect-error: a typed slot names where its refusal comes from.
    const uncited = v.arrayLiteral('connections', { typedAs: 'Dictionary' });
    expect(uncited).toBeTypeOf('function');
  });
});

describe('arrayLiteralElements', () => {
  it('reads the body of the bare literal', () => {
    expect(arrayLiteralElements('[0, 4, 2]')).toBe('0, 4, 2');
    expect(arrayLiteralElements('  [ ]  ')).toBe(' ');
  });

  it('reads the body from INSIDE the typed wrapper, not off the head', () => {
    // `value.trim().slice(1, -1)` gives `rray[int]([0, 4, 2`, text that is not
    // the array.
    expect(arrayLiteralElements('Array[int]([0, 4, 2])')).toBe('0, 4, 2');
    expect(arrayLiteralElements('Array[ Vector2i ]([Vector2i(0, 0)])')).toBe('Vector2i(0, 0)');
    expect(arrayLiteralElements('Array[int]([])')).toBe('');
  });
});
