/**
 * The heading, property and line helpers the parser is built on.
 */

import { describe, it, expect } from 'vitest';
import {
  parseHeading,
  parseProperty,
  isHeading,
  isGodotBlank,
  isLenientBlank,
  godotIndent,
  headerIndent,
  leadingSpace,
  trimEndSpace,
  isSectionHeading,
} from './utils';

describe('parseHeading', () => {
  it('should parse simple heading without attributes', () => {
    const result = parseHeading('[gd_scene]');

    expect(result).not.toBeNull();
    expect(result!.type).toBe('gd_scene');
    expect(result!.attributes).toEqual({});
  });

  it('should parse heading with single attribute', () => {
    const result = parseHeading('[node name="Root"]');

    expect(result).not.toBeNull();
    expect(result!.type).toBe('node');
    expect(result!.attributes).toEqual({ name: 'Root' });
  });

  it('should parse heading with multiple attributes', () => {
    const result = parseHeading('[node name="Child" type="Node3D" parent="."]');

    expect(result).not.toBeNull();
    expect(result!.type).toBe('node');
    expect(result!.attributes).toEqual({
      name: 'Child',
      type: 'Node3D',
      parent: '.',
    });
  });

  it('should parse heading with quoted values containing spaces', () => {
    const result = parseHeading('[ext_resource type="PackedScene" path="res://my scene.tscn"]');

    expect(result).not.toBeNull();
    expect(result!.attributes.path).toBe('res://my scene.tscn');
  });

  it('should handle escaped quotes in values', () => {
    const result = parseHeading('[node name="Node with \\"quotes\\""]');

    expect(result).not.toBeNull();
    expect(result!.attributes.name).toBe('Node with "quotes"');
  });

  it('should parse heading with unquoted values', () => {
    const result = parseHeading('[gd_scene format=3]');

    expect(result).not.toBeNull();
    expect(result!.attributes.format).toBe('3');
  });

  it('should parse heading with mixed quoted and unquoted values', () => {
    const result = parseHeading('[gd_scene load_steps=77 format=3 uid="uid://abc123"]');

    expect(result).not.toBeNull();
    expect(result!.attributes).toEqual({
      load_steps: '77',
      format: '3',
      uid: 'uid://abc123',
    });
  });

  it('should handle heading with special characters in values', () => {
    const result = parseHeading('[ext_resource path="res://path/to/file.tscn" id="1_abc123"]');

    expect(result).not.toBeNull();
    expect(result!.attributes.path).toBe('res://path/to/file.tscn');
    expect(result!.attributes.id).toBe('1_abc123');
  });

  it('should handle heading with colons in values', () => {
    const result = parseHeading('[node instance=ExtResource("1_abc")]');

    expect(result).not.toBeNull();
    expect(result!.attributes.instance).toBe('ExtResource("1_abc")');
  });

  it('should return null for non-heading lines', () => {
    expect(parseHeading('not a heading')).toBeNull();
    expect(parseHeading('transform = Vector3(1, 2, 3)')).toBeNull();
    expect(parseHeading('')).toBeNull();
  });

  it('should return null for malformed headings', () => {
    expect(parseHeading('[incomplete')).toBeNull();
    expect(parseHeading('incomplete]')).toBeNull();
  });

  it('should handle headings with extra whitespace', () => {
    const result = parseHeading('  [ node   name="Root"   type="Node3D"  ]  ');

    expect(result).not.toBeNull();
    expect(result!.type).toBe('node');
    expect(result!.attributes.name).toBe('Root');
  });

  it('should handle empty attribute list', () => {
    const result = parseHeading('[editable path="Test"]');

    expect(result).not.toBeNull();
    expect(result!.type).toBe('editable');
  });
});

describe('parseHeading unclosed', () => {
  it('marks a string value whose closing quote is missing', () => {
    expect([...parseHeading('[node name="Box" type="Mesh]')!.unclosed]).toEqual(['type']);
  });

  it('marks an opening quote with nothing after it', () => {
    expect([...parseHeading('[node name="]')!.unclosed]).toEqual(['name']);
  });

  it('marks nothing on a heading whose strings all close', () => {
    expect(parseHeading('[node name="Box" type="Mesh" index=2]')!.unclosed.size).toBe(0);
  });
});

describe('parseHeading valueSpans', () => {
  it('spans a quoted value inside its quotes', () => {
    const line = '[node name="Box" type="MeshInstance3D"]';

    expect(parseHeading(line)!.valueSpans.type).toEqual({ start: 23, end: 37 });
  });

  it('spans a quoted value that holds an escaped quote', () => {
    const line = '[node name="say \\" type=Fake" type="Node3D"]';
    const { type } = parseHeading(line)!.valueSpans;

    expect(line.slice(type!.start, type!.end)).toBe('Node3D');
  });

  it('spans a value after white space around the equals sign', () => {
    const line = '[node name = "Root" type = "Node3D"]';
    const { name } = parseHeading(line)!.valueSpans;

    expect(line.slice(name!.start, name!.end)).toBe('Root');
  });

  it('spans a bracketed value whole', () => {
    const line = '[node name="N" groups=["a", "b"]]';
    const { groups } = parseHeading(line)!.valueSpans;

    expect(line.slice(groups!.start, groups!.end)).toBe('["a", "b"]');
  });

  it('spans a constructor value whole', () => {
    const line = '[node name="N" node_paths=PackedStringArray("a")]';
    const { node_paths } = parseHeading(line)!.valueSpans;

    expect(line.slice(node_paths!.start, node_paths!.end)).toBe('PackedStringArray("a")');
  });

  it('counts the white space before the heading', () => {
    const line = '  [sub_resource type="Mesh" id=1]';
    const { id } = parseHeading(line)!.valueSpans;

    expect(line.slice(id!.start, id!.end)).toBe('1');
  });
  it('keeps an attribute named __proto__ as a plain key', () => {
    const heading = parseHeading('[node __proto__="x" name="N"]')!;

    expect(Object.keys(heading.valueSpans)).toEqual(['__proto__', 'name']);
    expect(heading.attributes.__proto__).toBe('x');
  });

  it('reads the last occurrence of a repeated key', () => {
    const line = '[ext_resource id="1" id="2"]';
    const heading = parseHeading(line)!;

    expect(heading.attributes.id).toBe('2');
    expect(line.slice(heading.valueSpans.id!.start, heading.valueSpans.id!.end)).toBe('2');
  });
});

describe('parseProperty', () => {
  it('decodes a quoted property key and finds the assignment after it', () => {
    expect(parseProperty('"blend_shapes/eye=up 2" = 0.5')).toMatchObject({
      key: 'blend_shapes/eye=up 2',
      value: '0.5',
    });
  });

  it.each([
    ['position = Vector2(1, 2)', 11],
    ['texture =', 9],
    ['visible=\x01true', 9],
    ['  "blend_shapes/eye=up 2" = 0.5', 28],
  ])('gives the value column for %j', (line, column) => {
    expect(parseProperty(line)?.valueStart).toBe(column);
  });

  it('should parse simple property', () => {
    const result = parseProperty('position = Vector3(1, 2, 3)');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('position');
    expect(result!.value).toBe('Vector3(1, 2, 3)');
  });

  it('should parse property with transform', () => {
    const result = parseProperty('transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('transform');
    expect(result!.value).toBe('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)');
  });

  it('should handle properties with extra whitespace', () => {
    const result = parseProperty('  scale  =  Vector3(2, 2, 2)  ');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('scale');
    expect(result!.value).toBe('Vector3(2, 2, 2)');
  });

  it('should handle properties with = in value', () => {
    const result = parseProperty('expression = "a = b + c"');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('expression');
    expect(result!.value).toBe('"a = b + c"');
  });

  it('should handle string properties', () => {
    const result = parseProperty('script = ExtResource("1_abc")');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('script');
    expect(result!.value).toBe('ExtResource("1_abc")');
  });

  it('should handle numeric properties', () => {
    const result = parseProperty('size = 42');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('size');
    expect(result!.value).toBe('42');
  });

  it('should handle boolean properties', () => {
    const result = parseProperty('visible = true');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('visible');
    expect(result!.value).toBe('true');
  });

  it('should return null for empty lines', () => {
    expect(parseProperty('')).toBeNull();
    expect(parseProperty('   ')).toBeNull();
  });

  it('should return null for comment lines', () => {
    expect(parseProperty('; This is a comment')).toBeNull();
  });

  it('should return null for lines without =', () => {
    expect(parseProperty('not a property')).toBeNull();
    expect(parseProperty('just some text')).toBeNull();
  });

  it('should handle properties with underscores', () => {
    const result = parseProperty('my_property = value');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('my_property');
  });

  it('should handle properties with numbers in key', () => {
    const result = parseProperty('property2 = value');

    expect(result).not.toBeNull();
    expect(result!.key).toBe('property2');
  });
});

describe('isHeading', () => {
  it('should identify valid headings', () => {
    expect(isHeading('[gd_scene]')).toBe(true);
    expect(isHeading('[node name="Test"]')).toBe(true);
    expect(isHeading('  [ext_resource]  ')).toBe(true);
  });

  it('should reject non-headings', () => {
    expect(isHeading('transform = Vector3(1, 2, 3)')).toBe(false);
    expect(isHeading('not a heading')).toBe(false);
    expect(isHeading('')).toBe(false);
  });

  it('should reject malformed headings', () => {
    expect(isHeading('[incomplete')).toBe(false);
    expect(isHeading('incomplete]')).toBe(false);
  });

  it('should handle whitespace', () => {
    expect(isHeading('   [node]   ')).toBe(true);
  });
});

describe('isGodotBlank', () => {
  it('should identify empty lines', () => {
    expect(isGodotBlank('')).toBe(true);
    expect(isGodotBlank('   ')).toBe(true);
    expect(isGodotBlank('\t')).toBe(true);
    expect(isGodotBlank('  \t  ')).toBe(true);
    expect(isGodotBlank('\x01\x1f')).toBe(true);
  });

  it('should reject non-empty lines', () => {
    expect(isGodotBlank('[node]')).toBe(false);
    expect(isGodotBlank('; comment')).toBe(false);
    expect(isGodotBlank('a')).toBe(false);
    expect(isGodotBlank('  a  ')).toBe(false);
  });

  it('reads a no-break space, as `get_token` does', () => {
    expect(isGodotBlank('\u00a0')).toBe(false);
  });
});

describe('isLenientBlank', () => {
  it('skips a line of JavaScript white space that Godot reads', () => {
    expect(['\u00a0', '\u3000', '\ufeff', ' \t'].map(isLenientBlank)).toEqual([true, true, true, true]);
  });

  it('reads a line with text', () => {
    expect(isLenientBlank('\u00a0a')).toBe(false);
  });
});

describe('godotIndent', () => {
  it('counts the codes up to 32 that start a line', () => {
    expect(godotIndent('\0\x01\t \x1f[node]')).toBe(5);
  });

  it('stops at a code above 32, such as an NBSP', () => {
    expect(godotIndent(' [node]')).toBe(0);
    expect(godotIndent(' 　[node]')).toBe(1);
  });

  it('covers a line of only spaces, and is zero on an empty line', () => {
    expect(godotIndent('   ')).toBe(3);
    expect(godotIndent('')).toBe(0);
  });
});

describe('headerIndent', () => {
  it('starts the header past the codes Godot skips', () => {
    expect(headerIndent(' \t[gd_scene]')).toBe(2);
  });

  it('starts at a NUL before the header, which ends the stream', () => {
    expect(headerIndent(' \0[gd_scene]')).toBe(1);
  });

  it('gives the line length for a line of skipped codes only', () => {
    expect(headerIndent(' \t ')).toBe(3);
  });
});

describe('leadingSpace', () => {
  it('counts the codes up to 32 that start a line', () => {
    expect(leadingSpace('\0\x01\t \x1fkey')).toBe(5);
  });

  it('counts the JavaScript white space Godot does not, such as an NBSP', () => {
    expect(leadingSpace('  　key')).toBe(3);
  });

  it('covers a line of only spaces, and is zero on an empty line', () => {
    expect(leadingSpace('   ')).toBe(3);
    expect(leadingSpace('')).toBe(0);
  });
});

describe('trimEndSpace', () => {
  it('drops the codes up to 32 that end a string, where trimEnd keeps a control code', () => {
    expect(trimEndSpace('true\x01\t \x1f')).toBe('true');
  });

  it('keeps the white space that starts a string', () => {
    expect(trimEndSpace(' \x01true')).toBe(' \x01true');
  });
});

describe('isSectionHeading', () => {
  it('opens a section after a code up to 32 that Godot skips, where trim keeps a control code', () => {
    expect(isSectionHeading('\x01[node name="B" type="Node"]')).toBe(true);
  });

  it('opens no section at a bracket that names no section keyword', () => {
    expect(isSectionHeading('[b]bold[/b]')).toBe(false);
  });
});
