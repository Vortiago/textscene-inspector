/**
 * StrictTscnParser: headings the scanner cannot read at all: malformed
 * brackets, quoting and attribute syntax.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { StrictTscnParser } from './StrictTscnParser.js';

describe('StrictTscnParser', () => {
  let parser: StrictTscnParser;

  beforeEach(() => {
    parser = new StrictTscnParser();
  });

  describe('first tag', () => {
    it.each([
      ['', 1, 1, 'the file ends before it'],
      ['; comment\n\n', 1, 1, 'the file ends before it'],
      ['; comment\n\n  [node name="Root"\ntype="Node2D"]', 3, 3, "Unrecognized file type 'node'"],
      ['\t[node name="Root" type="Node2D" format=5]', 1, 2, 'Saved with newer format version'],
      [
        '\n  [gd_scene\n format="5"]\n[node name="Root" type="Node2D"]',
        2,
        3,
        'Saved with newer format version',
      ],
      ['[gd_resource format=5]\n[resource]', 1, 1, 'Saved with newer format version'],
      ['[node name="A" instance=ExtResource(1)]', 1, 1, "Unrecognized file type 'node'"],
      [
        '[node name="Root" type="Node2D" format=5 script=ExtResource(1)]',
        1,
        1,
        'Saved with newer format version',
      ],
      ['[node name="Root"\n instance=ExtResource(1)]', 1, 1, "Unrecognized file type 'node'"],
      [
        '[node name="Root" instance=ExtResource(1) groups=[unknown]]',
        1,
        1,
        "Unexpected identifier 'unknown'",
      ],
    ])('reports the failure at the first heading of %j', (text, line, column, reason) => {
      const { errors } = parser.parse(text);

      expect(errors).toEqual([
        expect.objectContaining({
          code: 'INVALID_HEADING_FORMAT',
          line,
          column,
          message: `Invalid file header: ${reason}`,
        }),
      ]);
      expect(errors[0]).toBeAtTier('error');
    });

    it('still validates a body in a headerless node', () => {
      const { errors } = parser.parse('[node name="Root" type="Node2D"]\nposition = false');

      expect(errors.map(({ line }) => line)).toEqual([1, 2]);
    });

    it('reports one header refusal after the first heading spans several lines', () => {
      const source =
        '[node name="Root"\n instance=ExtResource(1)]\n' +
        '[node name="Child" parent="." instance=ExtResource(2)]';
      const { errors } = parser.parse(source);

      expect(
        errors.filter(({ message }) => message.startsWith('Invalid file header')).map(({ line }) => line)
      ).toEqual([1]);
    });

    it.each([
      ['foo = 1\n[node name="Root" type="Node2D"]', 'Godot reads no body'],
      ['[ext_resource type="Texture2D" path="res://texture.png"]', 'Godot stops the load'],
      ['[node name="Root" type="Node2D"]\nvisible =', 'and Godot stops at the end of the file'],
      ['[node name="Root" type="Node2D"]\n= Broken(((', "Unexpected identifier 'Broken'"],
    ])('reports the header refusal before loader diagnostics for %j', (body, stopMessage) => {
      const refused = parser.parse(`[gd_scene format=5]\n${body}`);
      const supported = parser.parse(`[gd_scene format=3]\n${body}`);

      expect(refused.errors[0]).toMatchObject({
        line: 1,
        message: 'Invalid file header: Saved with newer format version',
      });
      expect(supported.errors.some(({ message }) => message.includes(stopMessage))).toBe(true);
      expect(refused.errors.some(({ message }) => message.includes(stopMessage))).toBe(false);
    });
  });

  // Godot 4.6.3 printed each reason when it loaded the file.
  describe('misplaced heading', () => {
    const NODE = '[node name="Root" type="Node3D"]';
    const CONNECTION = '[connection signal="ready" from="." to="." method="m"]';
    const SUB_RESOURCE = '[sub_resource type="BoxMesh" id="b"]';
    const EXT_RESOURCE = '[ext_resource type="Texture2D" path="res://a.png" id="1"]';

    it.each([
      ['gd_scene', `[editable path="A"]\n${NODE}`, 2, 'editable', "Unknown tag 'editable' in file"],
      ['gd_scene', `${CONNECTION}\n${NODE}`, 2, 'connection', "Unknown tag 'connection' in file"],
      ['gd_scene', `[resource]\n${NODE}`, 2, 'resource', "Unexpected 'resource' tag in a scene file"],
      ['gd_scene', `${NODE}\n[resource]`, 3, 'resource', "Unknown tag 'resource' in file"],
      ['gd_scene', `${NODE}\n[foo bar=1]`, 3, 'foo', "Unknown tag 'foo' in file"],
      ['gd_scene', `${NODE}\n${SUB_RESOURCE}`, 3, 'sub_resource', "Unknown tag 'sub_resource' in file"],
      [
        'gd_scene',
        `${SUB_RESOURCE}\n${EXT_RESOURCE}\n${NODE}`,
        3,
        'ext_resource',
        "Unknown tag 'ext_resource' in file",
      ],
      ['gd_resource type="BoxMesh"', NODE, 2, 'node', "Unexpected 'node' tag in a resource file"],
      [
        'gd_resource type="BoxMesh"',
        `[resource]\n${SUB_RESOURCE}`,
        3,
        'sub_resource',
        'Extra tag found when parsing main resource file',
      ],
    ])('reports where a [%s] file stops the load in %j', (header, body, line, type, reason) => {
      const { errors } = parser.parse(`[${header} format=3]\n${body}\n`);

      expect(errors).toEqual([
        expect.objectContaining({
          code: 'MISPLACED_HEADING',
          line,
          column: 1,
          message: `Godot stops the load at this [${type}] heading: ${reason}`,
        }),
      ]);
      expect(errors[0]).toBeAtTier('error');
    });

    it('reports the first of two misplaced headings, where Godot stops', () => {
      const { errors } = parser.parse(`[gd_scene format=3]\n[foo]\n[bar]\n${NODE}\n`);

      expect(errors.map(({ code, line }) => [code, line])).toEqual([['MISPLACED_HEADING', 2]]);
    });

    it('reports an empty key in the main resource, where Godot reads its tag again', () => {
      const { errors } = parser.parse('[gd_resource type="BoxMesh" format=3]\n\n[resource]\n = 1\n');

      expect(errors).toEqual([
        expect.objectContaining({
          code: 'MISPLACED_HEADING',
          line: 4,
          message:
            'Godot stops the load at this [resource] heading: Extra tag found when parsing main resource file',
        }),
      ]);
    });

    it.each([
      `${NODE}\n[editable path="A"]`,
      `${NODE}\n${CONNECTION}\n[node name="B" type="Node" parent="."]`,
    ])('accepts the headings of %j, which Godot loads', (body) => {
      const { errors } = parser.parse(`[gd_scene format=3]\n${body}\n`);

      expect(errors.filter(({ code }) => code === 'MISPLACED_HEADING')).toEqual([]);
    });
  });

  describe('Invalid Heading Format', () => {
    it('reports no property error for the line a refused heading stops on', () => {
      const result = parser.parse('[gd_scene format=3]\n\n[node name="Root" type="Node3D"\n@\n');

      expect(result.errors.map(({ code, line }) => [code, line])).toEqual([['INVALID_HEADING_FORMAT', 3]]);
    });

    it('reads an array on the line a refused heading stops in as that heading, not as a new one', () => {
      const result = parser.parse(
        '[gd_scene format=3]\n\n[node name="Root" type="Node3D" groups=\n[1, x]]\n'
      );

      expect(result.errors.map(({ code, line }) => [code, line])).toEqual([['INVALID_HEADING_FORMAT', 3]]);
      expect(result.scene?.nodes).toEqual([]);
    });

    it('should report INVALID_HEADING_FORMAT for a heading missing its closing bracket', () => {
      const content = `[gd_scene load_steps=1 format=3]

[node name="Root" type="Node3D"
`;

      const result = parser.parse(content);

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.code).toBe('INVALID_HEADING_FORMAT');
      expect(result.errors[0]!.line).toBe(3);
      expect(result.errors[0]!.message).toContain('Invalid heading format');
      // The scene comes back, but a heading that cannot be parsed yields no
      // node, so the rule phase has nothing to walk.
      expect(result.scene?.nodes).toEqual([]);
    });

    it('should report every malformed heading (edge-malformed-bracket fixture shape)', () => {
      // Mirrors scenes/fixtures/edge-malformed-bracket.tscn: both lines open a
      // bracket but never close it. Without this the property-parsing fallback
      // swallows them and the file lints clean.
      const content = `[gd_scene format=3

[node name="Root" type="Node3D"
`;

      const result = parser.parse(content);

      expect(result.errors).toHaveLength(2);
      expect(result.errors[0]!.code).toBe('INVALID_HEADING_FORMAT');
      expect(result.errors[0]!.line).toBe(1);
      expect(result.errors[1]!.code).toBe('INVALID_HEADING_FORMAT');
      expect(result.errors[1]!.line).toBe(3);
      // Every heading was unparseable, so the scene comes back empty.
      expect(result.scene?.nodes).toEqual([]);
    });

    it('does not flag bracket-opening lines inside a multi-line value', () => {
      // Continuation lines of an accumulated value may legitimately start
      // with '[' (arrays/dicts spanning lines), so no INVALID_HEADING_FORMAT.
      const content = `[gd_scene load_steps=2 format=3]

[sub_resource type="SpriteFrames" id="sf_1"]
animations = [{
"frames": [],
"name": &"default"
}]

[node name="Root" type="Node3D"]
`;

      const result = parser.parse(content);

      expect(result.errors).toHaveLength(0);
      expect(result.scene).toBeDefined();
      expect(result.scene!.internalResources).toHaveLength(1);
    });

    it('reads a heading split over lines as one heading, as Godot 4.6.3 loads it', () => {
      const content = `[gd_scene format=3]

[node name="Root"
type="Node3D"]
`;

      const result = parser.parse(content);

      expect(result.errors).toEqual([]);
      expect(result.scene?.nodes.map(({ name, type }) => ({ name, type }))).toEqual([
        { name: 'Root', type: 'Node3D' },
      ]);
    });

    it('reports a heading split over lines that does not parse at the line it starts on', () => {
      const content = `[gd_scene format=3]

[node name="Root"
type=]
`;

      expect(parser.parse(content).errors).toEqual([
        expect.objectContaining({ code: 'INVALID_HEADING_FORMAT', line: 3 }),
      ]);
    });

    it('should report error for heading without attributes', () => {
      const content = `[gd_scene load_steps=1 format=3]

[node]
`;

      const result = parser.parse(content);

      expect(result.errors.length).toBeGreaterThan(0);
      const error = result.errors.find(
        (e) => e.code === 'MISSING_NODE_NAME' || e.code === 'MISSING_NODE_IDENTIFIER'
      );
      expect(error).toBeDefined();
    });
  });
});
