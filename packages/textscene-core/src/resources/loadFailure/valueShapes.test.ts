import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import { sceneFailingReads } from './fileReads';
import { sceneFailureOf } from './sceneFailure';

const HEAD =
  '[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://r.gd" id="1"]\n\n' +
  '[sub_resource type="Resource" id="s1"]\n\n';

/** Godot 4.6.3: the failure per shape as a heading field, then as a body value, null if it loads. */
const SHAPES: readonly (readonly [string, string | null, string | null])[] = [
  ['1', null, null],
  ['-2.5', null, null],
  ['1e3', null, null],
  ['"a\\nb"', null, null],
  ['&"name"', null, null],
  [
    '^"a/b"',
    "res://case.tscn:7 - Parse Error: Expected value, got 'ERROR'.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['true', null, null],
  ['null', null, null],
  ['inf', null, null],
  ['nan', null, null],
  ['""', null, null],
  ['"\\u00e9"', null, null],
  ['[]', null, null],
  ['[1, [2, [3]]]', null, null],
  ['{}', null, null],
  ['{"a": {"b": [1]}}', null, null],
  ['Vector2(1, 2)', null, null],
  ['Color(1, 0, 0, 1)', null, null],
  ['Rect2i(0, 0, 1, 1)', null, null],
  ['Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)', null, null],
  ['PackedStringArray("a", "b")', null, null],
  ['PackedByteArray("AQID")', null, null],
  ['PackedInt32Array(1, 2)', null, null],
  ['NodePath("a/b")', null, null],
  [
    'StringName("x")',
    "res://case.tscn:7 - Parse Error: Unexpected identifier 'StringName'.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['Array[int]([1])', null, null],
  ['Array[Array]([[1]])', null, null],
  ['Array[Dictionary]([{}])', null, null],
  ['Array[Resource]([])', null, null],
  ['Array[Node]([])', null, null],
  ['Array[Unknown]([])', null, null],
  ['Array[ExtResource("1")]([])', null, null],
  ['Array[ExtResource( "1" )]([])', null, null],
  ['Array[SubResource("s1")]([])', null, null],
  ['Array[Resource("res://r.gd")]([])', null, null],
  [
    'Array[ExtResource("9")]([])',
    "res://case.tscn:7 - Parse Error: Can't load cached ext-resource id: 9.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['Dictionary[String, int]({"a": 1})', null, null],
  ['Dictionary[ExtResource("1"), int]({})', null, null],
  ['Dictionary[int, ExtResource("1")]({})', null, null],
  ['Dictionary[Resource, int]({})', null, null],
  ['Dictionary[int, Resource]({})', null, null],
  ['Dictionary[Foo, Bar]({})', null, null],
  ['Dictionary[Array, Dictionary]({})', null, null],
  ['ExtResource("1")', null, null],
  ['SubResource("s1")', null, null],
  ['Resource("res://r.gd")', null, null],
  ['Object(Resource, "resource_name": "x")', null, null],
  ['[ExtResource("1"), SubResource("s1")]', null, null],
  ['{"k": Array[ExtResource("1")]([])}', null, null],
  ['false', null, null],
  ['nil', null, null],
  ['-inf', null, null],
  ['inf_neg', null, null],
  ['0x1F', "res://case.tscn:7 - Parse Error: Expected '=' after identifier.", null],
  ['-0x10', "res://case.tscn:7 - Parse Error: Expected '=' after identifier.", null],
  ['1_000', "res://case.tscn:7 - Parse Error: Expected '=' after identifier.", null],
  [
    '.5',
    "res://case.tscn:7 - Parse Error: Expected value, got ''.''.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  [
    '-.5',
    "res://case.tscn:7 - Parse Error: Expected value, got 'ERROR'.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['5.', null, null],
  [
    '+1',
    "res://case.tscn:7 - Parse Error: Expected value, got 'ERROR'.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['#ff0000', null, null],
  ['#f00', null, null],
  ['Vector3i(1, 2, 3)', null, null],
  ['Quaternion(0, 0, 0, 1)', null, null],
  ['Basis(1, 0, 0, 0, 1, 0, 0, 0, 1)', null, null],
  ['Plane(0, 1, 0, 0)', null, null],
  ['AABB(0, 0, 0, 1, 1, 1)', null, null],
  ['Projection(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)', null, null],
  ['PackedVector2Array(1, 2)', null, null],
  ['PackedColorArray(1, 0, 0, 1)', null, null],
  ['PackedFloat64Array(1.5)', null, null],
  ['PackedVector4Array()', null, null],
  ['RID()', null, null],
  ['Signal()', null, null],
  ['Callable()', null, null],
  ['Object(Resource, "resource_name": "x")', null, null],
  ['Dictionary[String, int]({})', null, null],
  ['"a\\"b"', null, null],
  ['"multi\nline"', null, null],
  ['1 ; c', 'res://case.tscn:8 - Parse Error: Expected identifier.', null],
  ['"x" ;c', 'res://case.tscn:8 - Parse Error: Expected identifier.', null],
  ['&"a\\nb"', null, null],
  ['{1: 2}', null, null],
  [
    '[,]',
    "res://case.tscn:7 - Parse Error: Expected value, got '',''.",
    'Parse Error: Parse error. [Resource file res://case.tscn:8]',
  ],
  ['[1,]', null, null],
  ['{"a": 1,}', null, null],
];

/** Body values Godot refuses and the previewer loads, owned by the port of the body reader. */
const BODY_GAPS = new Set(['StringName("x")', '[,]']);

function failureOf(text: string): string | null {
  const scene = 'res://case.tscn';
  const { parseStop } = sceneFailingReads(scene, new TscnParser().parse(text));
  return sceneFailureOf([], { scene, reads: [], parseStop })?.line ?? null;
}

describe('a value shape, read by the heading reader and the body reader, as Godot 4.6.3 loads it', () => {
  it.each(SHAPES)('%s as a heading field', (shape, heading) => {
    expect(failureOf(`${HEAD}[node name="Root" type="Node" x=${shape}]\n`)).toBe(heading);
  });

  it.each(SHAPES.filter(([shape]) => !BODY_GAPS.has(shape)))(
    '%s as a body value',
    (shape, _heading, body) => {
      expect(failureOf(`${HEAD}[node name="Root" type="Node"]\nmetadata/x = ${shape}\n`)).toBe(body);
    }
  );

  it.each([...BODY_GAPS])('%s as a body value still loads, a known gap', (shape) => {
    expect(failureOf(`${HEAD}[node name="Root" type="Node"]\nmetadata/x = ${shape}\n`)).toBeNull();
  });
});
