import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser.js';
import { sceneFailingReads } from './fileReads.js';
import { previewerFailureLine, treeOf } from './headingSweep.testkit.js';

type FirstTagCase = [file: string, text: string, godotLine: string | null, sceneTree: string];

/** Godot 4.6.3 results from firstTagSweep.mjs, with @ for the file path. */
const CASES: FirstTagCase[] = [
  [
    'node_absent_absent_end.tscn',
    '[node name="Root" type="Node2D"]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'ext_resource_absent_absent_end.tscn',
    '[ext_resource type="Script" path="res://real.gd" id="1"]',
    "@:1 - Parse Error: Unrecognized file type 'ext_resource'.",
    '',
  ],
  [
    'sub_resource_absent_absent_end.tscn',
    '[sub_resource type="Resource" id="a"]',
    "@:1 - Parse Error: Unrecognized file type 'sub_resource'.",
    '',
  ],
  [
    'resource_body.tres',
    '[resource]\nvalue = 1',
    "@:1 - Parse Error: Unrecognized file type 'resource'.",
    '',
  ],
  [
    'connection_absent_absent_end.tscn',
    '[connection signal="ready" from="." to="." method="_ready"]',
    "@:1 - Parse Error: Unrecognized file type 'connection'.",
    '',
  ],
  [
    'editable_absent_absent_end.tscn',
    '[editable path="Child"]',
    "@:1 - Parse Error: Unrecognized file type 'editable'.",
    '',
  ],
  ['gd_scen_absent_absent_end.tscn', '[gd_scen]', "@:1 - Parse Error: Unrecognized file type 'gd_scen'.", ''],
  [
    'uppercase_gd_scene_absent_absent_end.tscn',
    '[GD_SCENE]',
    "@:1 - Parse Error: Unrecognized file type 'GD_SCENE'.",
    '',
  ],
  [
    'leading_comment.tscn',
    '; c\n\n  [node name="Root" type="Node2D"]',
    "@:3 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'multiline_node.tscn',
    '[node name="Root"\n type="Node2D"]',
    "@:2 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'node_absent_absent_body.tscn',
    '[node name="Root" type="Node2D"]\nposition = Vector2(1, 2)',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root(1.0, 2.0)',
  ],
  [
    'node_absent_absent_heading.tscn',
    '[node name="Root" type="Node2D"]\n[node name="Child" type="Node2D" parent="."]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root[Child]',
  ],
  [
    'node_absent_absent_header.tscn',
    '[node name="Root" type="Node2D"]\n[gd_scene format=3]\n[node name="Root" type="Node2D"]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'gd_scen_absent_absent_heading.tscn',
    '[gd_scen]\n[unknown]',
    "@:1 - Parse Error: Unrecognized file type 'gd_scen'.",
    '',
  ],
  [
    'node_polygon.tscn',
    '[node name="Root" type="Node2D"]\n[node name="Shape" type="Polygon2D" parent="."]\npolygon = PackedVector2Array(0, 0, 32, 0, 0, 32)',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root[Shape]',
  ],
  [
    'node_existing_absent_end.tscn',
    '[node name="Root" type="Node2D" extra=ExtResource("real.gd")]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'node_literal_absent_end.tscn',
    '[node name="Root" type="Node2D" extra=Resource("res://real.gd")]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'instance_string.tscn',
    '[node name="Root" instance=ExtResource("1_abc")]',
    "@:1 - Parse Error: Can't load resource at path: 1_abc with uid: .",
    'Root',
  ],
  [
    'instance_number.tscn',
    '[node name="A" instance=ExtResource(1)]',
    '@:1 - Parse Error: Expected string as argument for Resource().',
    'A',
  ],
  [
    'newer_and_refused_field.tscn',
    '[node name="Root" type="Node2D" format=5 script=ExtResource(1)]\n' +
      '[node name="Child" type="Sprite2D" parent="."]',
    '@:1 - Parse Error: Expected string as argument for Resource().',
    'Root[Child]',
  ],
  [
    'node_absent_newer_end.tscn',
    '[node name="Root" type="Node2D" format=5]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'node_absent_current_end.tscn',
    '[node name="Root" type="Node2D" format=4]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'node_absent_fraction_end.tscn',
    '[node name="Root" type="Node2D" format=4.9]',
    "@:1 - Parse Error: Unrecognized file type 'node'.",
    'Root',
  ],
  [
    'gd_scene_absent_newer_body.tscn',
    '[gd_scene format=5]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'gd_scene_absent_quoted_body.tscn',
    '[gd_scene format="5"]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'gd_scene_absent_current_body.tscn',
    '[gd_scene format=4]\n[node name="Root" type="Node2D"]',
    null,
    'Root',
  ],
  [
    'gd_scene_absent_fraction_body.tscn',
    '[gd_scene format=4.9]\n[node name="Root" type="Node2D"]',
    null,
    'Root',
  ],
  ['gd_scene_absent_absent_body.tscn', '[gd_scene]\n[node name="Root" type="Node2D"]', null, 'Root'],
  [
    'multiline_format.tscn',
    '[gd_scene\n\nformat=5]\n[node name="Root" type="Node2D"]',
    '@:3 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  ['last_format.tscn', '[gd_scene format=5 format=4]\n[node name="Root" type="Node2D"]', null, 'Root'],
  ['later_format.tscn', '[gd_scene format=4]\n[node name="Root" type="Node2D" format=5]', null, 'Root'],
  [
    'gd_resource_absent_newer_body.tres',
    '[gd_resource type="Resource" format=5]\n[resource]',
    '@:1 - Parse Error: Saved with newer format version.',
    '',
  ],
  [
    'newer_resource_missing_type.tres',
    '[gd_resource format=5]\n[resource]',
    '@:1 - Parse Error: Saved with newer format version.',
    '',
  ],
  [
    'missing_before_newer.tscn',
    '[node name="Root" type="Node2D" format=5 x=Resource("res://gone.tres")]',
    "@:1 - Parse Error: Can't load resource at path: res://gone.tres with uid: .",
    'Root',
  ],
  ['empty.tscn', '', '@:1 - Parse Error: .', ''],
  ['blank_lines.tscn', '\n\n\n', '@:4 - Parse Error: .', ''],
  ['comment.tscn', '; c', '@:1 - Parse Error: .', ''],
  ['comments.tscn', '; c\n; d\n', '@:3 - Parse Error: .', ''],
  ['spaces.tscn', '  \t', '@:1 - Parse Error: .', ''],
  [
    'format_string_digits.tscn',
    '[gd_scene format="v5"]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  ['format_int_narrows.tscn', '[gd_scene format=4294967296]\n[node name="Root" type="Node2D"]', null, 'Root'],
  [
    'format_int_narrows_newer.tscn',
    '[gd_scene format=4294967301]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'format_large_int_narrows.tscn',
    '[gd_scene format=9007199254740997]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'format_float_overflows.tscn',
    '[gd_scene format=4294967301.0]\n[node name="Root" type="Node2D"]',
    null,
    'Root',
  ],
  [
    'format_token_overflows.tscn',
    '[gd_scene format=9223372036854775813]\n[node name="Root" type="Node2D"]',
    null,
    'Root',
  ],
  [
    'format_token_wrap_8.tscn',
    '[gd_scene format=92233720368547758085]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'format_token_wrap_9.tscn',
    '[gd_scene format=92233720368547758095]\n[node name="Root" type="Node2D"]',
    '@:1 - Parse Error: Saved with newer format version.',
    'Root',
  ],
  [
    'ext_resource_header_uid.tscn',
    '[node name="Root" type="Node2D" script=ExtResource("uid://dead","res://absent.gd")]',
    "@:1 - Parse Error: Can't load resource at path: res://absent.gd with uid: uid://dead.",
    'Root',
  ],
  [
    'sub_resource_header_uid.tscn',
    '[node name="Root" type="Node2D" script=SubResource("res://absent.gd","uid://dead")]',
    "@:1 - Parse Error: Can't load resource at path: res://absent.gd with uid: uid://dead.",
    'Root',
  ],
];

describe('Godot opens the text file', () => {
  it.each(CASES)('%s reports the measured first-tag failure', (file, text, godotLine) => {
    const path = `res://${file}`;
    const scene = new TscnParser().parse(text);
    const line = previewerFailureLine(
      path,
      sceneFailingReads(path, scene),
      (file) => file === 'res://real.gd'
    );
    expect(line).toBe(godotLine?.replace('@', path) ?? null);
  });

  it.each(CASES)('%s keeps the lenient tree', (_file, text, _godotLine, tree) => {
    const { nodes } = new TscnParser().parse(text);
    expect(nodes.map(treeOf).join(', ')).toBe(tree);
  });
});
