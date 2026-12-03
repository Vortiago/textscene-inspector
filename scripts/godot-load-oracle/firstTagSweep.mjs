import { writeCaseFiles } from './writeCaseFiles.mjs';

const ROOT = '[node name="Root" type="Node2D"]';
const FIRST_TAGS = {
  gd_scene: '',
  gd_resource: 'type="Resource"',
  node: 'name="Root" type="Node2D"',
  ext_resource: 'type="Script" path="res://real.gd" id="1"',
  sub_resource: 'type="Resource" id="a"',
  resource: '',
  connection: 'signal="ready" from="." to="." method="_ready"',
  editable: 'path="Child"',
  gd_scen: '',
  GD_SCENE: '',
};
const FORMATS = { absent: '', current: '4', newer: '5', quoted: '"5"', fraction: '4.9' };
const READS = {
  absent: '',
  missing: 'ExtResource("1_abc")',
  existing: 'ExtResource("real.gd")',
  literal: 'Resource("res://real.gd")',
  number: 'ExtResource(1)',
};

function suffixes(tag) {
  const main = tag === 'gd_resource' ? '[resource]' : ROOT;
  return {
    end: '',
    body: tag === 'node' ? '\nposition = Vector2(1, 2)' : `\n${main}`,
    heading: tag === 'node' ? '\n[node name="Child" type="Node2D" parent="."]' : '\n[unknown]',
    header: '\n[gd_scene format=3]\n' + ROOT,
  };
}

function firstTagCases() {
  const cases = [];
  for (const [tag, fields] of Object.entries(FIRST_TAGS)) {
    const caseTag = tag === 'GD_SCENE' ? 'uppercase_gd_scene' : tag;
    const extension = tag === 'gd_resource' || tag === 'resource' ? 'tres' : 'tscn';
    for (const [readName, read] of Object.entries(READS)) {
      for (const [formatName, format] of Object.entries(FORMATS)) {
        const heading = [tag, fields, format && `format=${format}`, read && `extra=${read}`]
          .filter(Boolean)
          .join(' ');
        for (const [tailName, tail] of Object.entries(suffixes(tag))) {
          cases.push({
            file: `${caseTag}_${readName}_${formatName}_${tailName}.${extension}`,
            text: `[${heading}]${tail}`,
          });
        }
      }
    }
  }
  return cases;
}

const extraCases = {
  'empty.tscn': '',
  'blank_lines.tscn': '\n\n\n',
  'comment.tscn': '; c',
  'comments.tscn': '; c\n; d\n',
  'spaces.tscn': '  \t',
  'leading_comment.tscn': `; c\n\n  ${ROOT}`,
  'multiline_node.tscn': '[node name="Root"\n type="Node2D"]',
  'multiline_format.tscn': `[gd_scene\n\nformat=5]\n${ROOT}`,
  'missing_before_newer.tscn': '[node name="Root" type="Node2D" format=5 x=Resource("res://gone.tres")]',
  'instance_string.tscn': '[node name="Root" instance=ExtResource("1_abc")]',
  'instance_number.tscn': '[node name="A" instance=ExtResource(1)]',
  'resource_body.tres': '[resource]\nvalue = 1',
  'node_polygon.tscn': `${ROOT}\n[node name="Shape" type="Polygon2D" parent="."]\npolygon = PackedVector2Array(0, 0, 32, 0, 0, 32)`,
  'newer_resource_missing_type.tres': '[gd_resource format=5]\n[resource]',
  'last_format.tscn': `[gd_scene format=5 format=4]\n${ROOT}`,
  'later_format.tscn': `[gd_scene format=4]\n[node name="Root" type="Node2D" format=5]`,
  'format_string_digits.tscn': `[gd_scene format="v5"]\n${ROOT}`,
  'format_int_narrows.tscn': `[gd_scene format=4294967296]\n${ROOT}`,
  'format_int_narrows_newer.tscn': `[gd_scene format=4294967301]\n${ROOT}`,
  'format_large_int_narrows.tscn': `[gd_scene format=9007199254740997]\n${ROOT}`,
  'format_float_overflows.tscn': `[gd_scene format=4294967301.0]\n${ROOT}`,
  'format_token_overflows.tscn': `[gd_scene format=9223372036854775813]\n${ROOT}`,
  'format_token_wrap_8.tscn': `[gd_scene format=92233720368547758085]\n${ROOT}`,
  'format_token_wrap_9.tscn': `[gd_scene format=92233720368547758095]\n${ROOT}`,
  'ext_resource_header_uid.tscn':
    '[node name="Root" type="Node2D" script=ExtResource("uid://dead","res://absent.gd")]',
  'sub_resource_header_uid.tscn':
    '[node name="Root" type="Node2D" script=SubResource("res://absent.gd","uid://dead")]',
  'real.gd': 'extends Node2D\n',
};

const cases = [...firstTagCases(), ...Object.entries(extraCases).map(([file, text]) => ({ file, text }))];
console.log(writeCaseFiles(process.argv[2], cases));
