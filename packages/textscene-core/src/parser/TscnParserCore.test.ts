/**
 * Tests for TscnParserCore callback pattern
 */

import { describe, it, expect, vi } from 'vitest';
import { TscnParserCore } from './TscnParserCore.js';
import type { NodeCreator, ParseObserver } from './TscnParserCore.js';
import type { RawNode } from './types.js';

describe('TscnParserCore', () => {
  const parser = new TscnParserCore();
  const simpleCreator: NodeCreator<RawNode> = (heading, properties) => ({
    rawProperties: properties,
    name: heading.attributes.name || '',
    type: heading.attributes.type || '',
    parent: heading.attributes.parent,
    children: [],
  });

  it('keeps an empty value empty and reads the key on the next line', () => {
    const content = '[node name="Root" type="Node2D"]\ntexture =\nposition = Vector2(1, 2)\n';
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.nodes[0]?.rawProperties).toEqual({ texture: '', position: 'Vector2(1, 2)' });
  });

  it('keeps the first body of a sub-resource that an empty key repeats, as Godot 4.6.3 loads it', () => {
    const content =
      '[gd_scene format=3]\n\n[sub_resource type="BoxMesh" id="b"]\nsize = Vector3(2, 2, 2)\n= 1\nsize = Vector3(5, 5, 5)\n';
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.internalResources.find(({ id }) => id === 'b')?.data).toEqual({
      size: 'Vector3(2, 2, 2)',
    });
  });

  it('reads a string that holds an `=` on the line after its key as the value', () => {
    const content = '[node name="Root" type="Node2D"]\nmetadata/a =\n"x=y"\nvisible = false\n';
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.nodes[0]?.rawProperties).toEqual({ 'metadata/a': '"x=y"', visible: 'false' });
  });

  it('consumes a quoted token as the awaited value before reading another assignment', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
metadata/label =
"caption" "metadata/second" = 2
metadata/last = false`;
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.nodes[0]?.rawProperties).toEqual({
      'metadata/label': '"caption"',
      'metadata/second': '2',
      'metadata/last': 'false',
    });
    expect(scene.headingStop).toBeUndefined();
  });

  it('reports a refused value after an awaited quoted token', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
metadata/label =
"caption" = MissingValue()`;
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.headingStop).toMatchObject({ line: 4 });
    expect(scene.nodes[0]?.rawProperties).toEqual({ 'metadata/label': '"caption"' });
  });

  it('repeats the root heading after an empty assignment, so the scene builds no instance', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
metadata/label =
"caption" = 32
metadata/last = false
[node name="Child" type="Node" parent="."]
metadata/child = true`;
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.nodes[0]?.rawProperties).toEqual({ 'metadata/label': '"caption"' });
    expect(scene.nodes[0]?.children[0]?.rawProperties).toEqual({ 'metadata/child': 'true' });
    expect(scene.headingStop).toBeUndefined();
    expect(scene.refusesToInstantiate).toBe(true);
  });

  it('still checks the file body between an empty assignment and the next declared heading', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
"" = 32
metadata/after = }
[node name="Child" type="Node" parent="."]`;
    const onError = vi.fn();
    const { scene } = parser.parse(content, simpleCreator, { onError });
    expect(scene.headingStop).toMatchObject({ line: 4 });
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ line: 4, code: 'INVALID_PROPERTY_FORMAT' })
    );
    expect(scene.nodes[0]?.children[0]?.name).toBe('Child');
  });

  it('reports the actual token line of a refusal in a multiline empty assignment', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
"" = [1,
MissingValue()]`;
    const onError = vi.fn();
    const { scene } = parser.parse(content, simpleCreator, { onError });
    expect(scene.headingStop).toMatchObject({ line: 4 });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ line: 4, column: 1 }));
  });

  it('records a resource read before a later refusal in an empty assignment', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
"" = [ExtResource("missing"),
MissingValue()]`;
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.fileValues?.[0]?.text).toContain('ExtResource("missing")');
    expect(scene.headingStop).toMatchObject({ line: 4 });
  });

  it('resumes at a heading after an empty quoted key', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
"" [node name="Child" type="Node" parent="."]
metadata/last = false`;
    const onError = vi.fn();
    const { scene } = parser.parse(content, simpleCreator, { onError });
    expect(scene.nodes[0]?.rawProperties).toEqual({});
    expect(scene.nodes[0]?.children[0]?.rawProperties).toEqual({ 'metadata/last': 'false' });
    expect(onError).not.toHaveBeenCalled();
  });

  it('reads suffixes after quoted keys and comments before their delimiter', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
prefix"metadata/base"suffix = 11
"metadata/quoted" ; ignore the rest of this line
= 17`;
    const onError = vi.fn();
    const { scene } = parser.parse(content, simpleCreator, { onError });
    expect(scene.nodes[0]?.rawProperties).toEqual({ 'metadata/basesuffix': '11', 'metadata/quoted': '17' });
    expect(onError).not.toHaveBeenCalled();
  });

  it('refuses an invalid escape in a quoted key and recovers the next heading', () => {
    const content = `[gd_scene format=3]
[node name="Root" type="Node"]
"metadata/multi
key\\u12XX" = true
[node name="Child" type="Node" parent="."]`;
    const onError = vi.fn();
    const { scene } = parser.parse(content, simpleCreator, { onError });
    expect(scene.headingStop).toMatchObject({ line: 4, error: 'Malformed hex constant in string' });
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ line: 4, code: 'INVALID_PROPERTY_FORMAT' })
    );
    expect(scene.nodes[0]?.rawProperties).toEqual({});
    expect(scene.nodes[0]?.children[0]?.name).toBe('Child');
  });

  it('keeps an empty value empty before a heading after a control code Godot skips', () => {
    const content = '[node name="Root" type="Node2D"]\nkey =\n\x01[node name="B" type="Node" parent="."]\n';
    const { scene } = parser.parse(content, simpleCreator);
    expect(scene.nodes[0]?.rawProperties).toEqual({ key: '' });
  });

  describe('callback pattern', () => {
    it('should call node creator for each node heading', () => {
      const content = `
[node name="Root" type="Node3D"]

[node name="Child" type="MeshInstance3D" parent="Root"]
mesh = SubResource("mesh_1")
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        parent: heading.attributes.parent,
        rawProperties: properties,
        children: [],
      }));

      parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledTimes(2);

      // First call: Root node
      expect(mockCreator).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          type: 'node',
          attributes: expect.objectContaining({
            name: 'Root',
            type: 'Node3D',
          }),
        }),
        {}
      );

      // Second call: Child node
      expect(mockCreator).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          type: 'node',
          attributes: expect.objectContaining({
            name: 'Child',
            type: 'MeshInstance3D',
            parent: 'Root',
          }),
        }),
        { mesh: 'SubResource("mesh_1")' }
      );
    });

    it('should handle null return from node creator', () => {
      const content = `[node name="Root" type="Node3D"]`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>(() => null);

      const { scene } = parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledTimes(1);
      expect(scene.nodes).toEqual([]);
    });

    it('should pass accumulated properties to node creator', () => {
      const content = `
[node name="Mesh" type="MeshInstance3D"]
mesh = SubResource("mesh_1")
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
cast_shadow = 1
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        rawProperties: properties,
        children: [],
      }));

      parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledWith(expect.any(Object), {
        mesh: 'SubResource("mesh_1")',
        transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)',
        cast_shadow: '1',
      });
    });

    // Godot sets each property in file order, so the last one wins (`resource_format_text.cpp:304`, `:694`).
    it('keeps the last value of a property written twice', () => {
      const content = `
[node name="Sun" type="DirectionalLight3D"]
light_energy = 1.5
light_energy = 2.5
`;
      const creator = vi.fn<NodeCreator<RawNode>>(simpleCreator);

      parser.parse(content, creator);

      expect(creator).toHaveBeenCalledWith(expect.any(Object), { light_energy: '2.5' });
    });
  });

  describe('resource parsing', () => {
    it('should parse external resources without calling node creator', () => {
      const content = `
[ext_resource type="Texture2D" path="res://icon.png" id="texture_1"]

[node name="Root" type="Node3D"]
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        rawProperties: properties,
        children: [],
      }));

      const { scene } = parser.parse(content, mockCreator);

      // Node creator should only be called for nodes, not resources
      expect(mockCreator).toHaveBeenCalledTimes(1);
      expect(scene.externalResources).toHaveLength(1);
      expect(scene.externalResources[0]).toMatchObject({
        type: 'Texture2D',
        path: 'res://icon.png',
      });
    });

    it('should parse internal resources without calling node creator', () => {
      const content = `
[sub_resource type="ArrayMesh" id="mesh_1"]

[node name="Root" type="Node3D"]
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        rawProperties: properties,
        children: [],
      }));

      const { scene } = parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledTimes(1);
      expect(scene.internalResources).toHaveLength(1);
      expect(scene.internalResources[0]).toMatchObject({ id: 'mesh_1', type: 'ArrayMesh' });
    });

    it("keeps a .tres file's [resource] body, typed by its header", () => {
      const content = `[gd_resource type="MeshLibrary" format=3]

[ext_resource type="PackedScene" path="res://tree.glb" id="1_tree"]

[resource]
item/0/name = "Tree"
item/0/mesh = ExtResource("1_tree")
`;

      const { scene } = parser.parse(content, () => null);

      expect(scene.resourceType).toBe('MeshLibrary');
      expect(scene.mainResource).toEqual({
        data: { 'item/0/name': '"Tree"', 'item/0/mesh': 'ExtResource("1_tree")' },
      });
    });

    it('keeps the header type of a .tres that has no [resource] body', () => {
      const { scene } = parser.parse('[gd_resource type="Environment" format=3]\n', () => null);

      expect(scene.resourceType).toBe('Environment');
      expect(scene).not.toHaveProperty('mainResource');
    });

    it.each([
      ['a whole header', '[gd_resource type="Mesh" type="Environment" format=3]\n'],
      ['a header refused past its line', '[gd_resource type="Mesh" type="Environment"\nformat=]\n'],
    ])('keeps the last type field of %s, as the tag map does', (_shape, content) => {
      expect(parser.parse(content, () => null).scene.resourceType).toBe('Environment');
    });

    it('leaves the header type and the main resource absent for a scene', () => {
      const { scene } = parser.parse('[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n', () => null);

      expect(scene).not.toHaveProperty('resourceType');
      expect(scene).not.toHaveProperty('mainResource');
    });
  });

  describe('headings beside the scene', () => {
    const content = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Lost" type="Node3D" parent="Missing"]
`;
    it('returns every node heading with its line, in scan order', () => {
      const { origins } = parser.parse(content, simpleCreator);

      // `Lost` is re-rooted, and its heading's node keeps the name the file wrote.
      expect(origins.map(({ node, line }) => [node.name, line])).toEqual([
        ['Root', 3],
        ['Lost', 5],
      ]);
    });

    it('keeps the linter-only facts off the scene', () => {
      const { scene } = parser.parse(content, simpleCreator);

      expect(Object.keys(scene).sort()).toEqual([
        'externalResources',
        'internalResources',
        'nodes',
        'refusesToInstantiate',
      ]);
    });

    it('leaves out a heading whose node creator returns null', () => {
      expect(parser.parse(content, () => null).origins).toEqual([]);
    });
  });

  describe('tables a lookup indexes once', () => {
    const content = `[gd_scene format=3]

[ext_resource type="Texture2D" path="res://a.png" id="1"]

[sub_resource type="BoxMesh" id="box"]

[node name="Root" type="Node3D"]
`;

    it.each(['externalResources', 'internalResources'] as const)('refuses a write to %s', (table) => {
      const { scene } = parser.parse(content, simpleCreator);

      expect(() => (scene[table] as unknown[]).splice(0, 1)).toThrow(TypeError);
    });

    it('refuses a write to the heading origins', () => {
      const { origins } = parser.parse(content, simpleCreator);

      expect(() => (origins as unknown[]).splice(0, 1)).toThrow(TypeError);
    });
  });

  describe('scene tree building', () => {
    it('should build scene tree from flat node list', () => {
      const content = `
[node name="Root" type="Node3D"]

[node name="Child1" type="Node3D" parent="."]

[node name="Child2" type="Node3D" parent="."]

[node name="GrandChild" type="Node3D" parent="Child1"]
`;

      const { scene } = parser.parse(content, simpleCreator);

      expect(scene.nodes).toHaveLength(1); // Only root node
      expect(scene.nodes[0]?.name).toBe('Root');
      expect(scene.nodes[0]?.children).toHaveLength(2);

      // Find Child1 and Child2 (order may vary)
      const childNames = scene.nodes[0]?.children.map((c) => c.name);
      expect(childNames).toContain('Child1');
      expect(childNames).toContain('Child2');

      // Find Child1 and verify it has GrandChild
      const child1 = scene.nodes[0]?.children.find((c) => c.name === 'Child1');
      expect(child1).toBeDefined();
      expect(child1?.children).toHaveLength(1);
      expect(child1?.children[0]?.name).toBe('GrandChild');
    });
  });

  describe('edge cases', () => {
    it('should handle empty content', () => {
      const mockCreator = vi.fn<NodeCreator<RawNode>>();
      const { scene } = parser.parse('', mockCreator);

      expect(mockCreator).not.toHaveBeenCalled();
      expect(scene.nodes).toEqual([]);
      expect(scene.externalResources).toEqual([]);
      expect(scene.internalResources).toEqual([]);
    });

    it('should handle comments and empty lines', () => {
      const content = `
; This is a comment

[node name="Root" type="Node3D"]

; Another comment
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        rawProperties: properties,
        children: [],
      }));

      const { scene } = parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledTimes(1);
      expect(scene.nodes).toHaveLength(1);
    });

    it('should handle malformed headings gracefully', () => {
      const content = `
[invalid heading without attributes]
[node name="Valid" type="Node3D"]
`;

      const mockCreator = vi.fn<NodeCreator<RawNode>>((heading, properties) => ({
        name: heading.attributes.name || '',
        type: heading.attributes.type || '',
        rawProperties: properties,
        children: [],
      }));

      // Should not throw, just skip invalid headings
      const { scene } = parser.parse(content, mockCreator);

      expect(mockCreator).toHaveBeenCalledTimes(1);
      expect(scene.nodes).toHaveLength(1);
    });
  });

  describe('observer seam', () => {
    it('produces identical output with and without an observer', () => {
      const content = `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://icon.png" id="1"]

[sub_resource type="BoxMesh" id="BoxMesh_1"]
size = Vector3(1, 2, 3)

[node name="Root" type="Node3D"]
visible = true

[node name="Label" type="Label" parent="."]
text = "multi
line"
garbage-line-without-equals
[node name="Broken" type="Node3D"
`;

      const bare = parser.parse(content, simpleCreator);
      const observed = parser.parse(content, simpleCreator, {
        onError: () => {},
        onSectionStart: () => {},
        onProperty: () => {},
        onSectionBuilt: () => {},
      });

      expect(observed.scene).toEqual(bare.scene);
      expect(observed.origins).toEqual(bare.origins);
    });

    it('places a refused heading at its `[`, past a control character Godot skips', () => {
      const onError = vi.fn<NonNullable<ParseObserver['onError']>>();

      parser.parse('[gd_scene format=3]\n\x01[node name=]\n', simpleCreator, { onError });

      expect(onError.mock.calls[0]![0]).toMatchObject({ code: 'INVALID_HEADING_FORMAT', line: 2, column: 2 });
    });

    it('fires onError with INVALID_HEADING_FORMAT and line number for a malformed heading', () => {
      const content = `[gd_scene format=3]

[node name="Root" type="Node3D"
`;
      const onError = vi.fn<NonNullable<ParseObserver['onError']>>();

      parser.parse(content, simpleCreator, { onError });

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        message: 'Invalid heading format: "[node name="Root" type="Node3D""',
        line: 3,
        column: 1,
        code: 'INVALID_HEADING_FORMAT',
      });
    });

    it('fires onError with INVALID_PROPERTY_FORMAT and line number for a malformed property', () => {
      const content = `[gd_scene format=3]

[node name="Root" type="Node3D"]
notaproperty
`;
      const onError = vi.fn<NonNullable<ParseObserver['onError']>>();

      parser.parse(content, simpleCreator, { onError });

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        message: 'Invalid property format: "notaproperty"',
        line: 4,
        column: 1,
        code: 'INVALID_PROPERTY_FORMAT',
      });
    });

    it('does not fire onError for bracket lines inside a multi-line accumulation', () => {
      const content = `[gd_scene format=3]

[sub_resource type="SpriteFrames" id="sf"]
animations = [{
"frames": [],
}]

[node name="Root" type="Node3D"]
`;
      const onError = vi.fn<NonNullable<ParseObserver['onError']>>();

      parser.parse(content, simpleCreator, { onError });

      expect(onError).not.toHaveBeenCalled();
    });

    it('reports the value of a multiline key and reads the heading after it', () => {
      const content =
        '[gd_scene format=3]\n[node name="Root" type="Node"]\n"metadata/up\ndown" = 2 [node name="Child" type="Node" parent="."]';
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();
      const { scene } = parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          key: 'metadata/up\ndown',
          value: '2',
          line: 3,
          column: 0,
          keyEnd: { line: 4, column: 5 },
          valueStart: { line: 4, column: 8 },
          endLine: 4,
        })
      );
      expect(scene.nodes[0]?.children[0]?.name).toBe('Child');
    });

    it('fires onProperty with starting line, ownerType, and isMultiline per section', () => {
      const content = `[gd_scene format=3]

[sub_resource type="BoxMesh" id="bm"]
size = Vector3(1, 2, 3)

[node name="Title" type="Label"]
text = "first
second"
visible = true
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenCalledTimes(3);
      // sub_resource property: ownerType from the heading's type attribute
      expect(onProperty).toHaveBeenNthCalledWith(1, {
        section: 'sub_resource',
        ownerType: 'BoxMesh',
        key: 'size',
        value: 'Vector3(1, 2, 3)',
        line: 4,
        column: 0,
        keyEnd: { line: 4, column: 4 },
        valueStart: { line: 4, column: 7 },
        endLine: 4,
        isMultiline: false,
        stored: { key: 'size', value: 'Vector3(1, 2, 3)' },
      });
      // accumulated multi-line value: STARTING line, isMultiline=true
      expect(onProperty).toHaveBeenNthCalledWith(2, {
        section: 'node',
        ownerType: 'Label',
        key: 'text',
        value: '"first\nsecond"',
        line: 7,
        column: 0,
        keyEnd: { line: 7, column: 4 },
        valueStart: { line: 7, column: 7 },
        endLine: 8,
        isMultiline: true,
        stored: { key: 'text', value: '"first\nsecond"' },
      });
      // single-line property after the multi-line one: its own line number
      expect(onProperty).toHaveBeenNthCalledWith(3, {
        section: 'node',
        ownerType: 'Label',
        key: 'visible',
        value: 'true',
        line: 9,
        column: 0,
        keyEnd: { line: 9, column: 7 },
        valueStart: { line: 9, column: 10 },
        endLine: 9,
        isMultiline: false,
        stored: { key: 'visible', value: 'true' },
      });
    });

    it('gives the key column past a heading and the start of a value on a later line', () => {
      const content = '[node name="R" type="Node2D"] visible =\n  false\n';
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty.mock.calls[0]![0]).toMatchObject({ column: 30, valueStart: { line: 2, column: 2 } });
    });

    it.each([
      ["on its key's line", 'position = Vector2(1, 2)   '],
      ['on a later line', 'position =\n    Vector2(1, 2)   '],
    ])('reads a value %s without the space around it', (_place, body) => {
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(`[node name="R" type="Node2D"]\n${body}\n`, simpleCreator, { onProperty });

      expect(onProperty.mock.calls[0]![0]).toMatchObject({
        value: 'Vector2(1, 2)',
        stored: { value: 'Vector2(1, 2)' },
      });
    });

    it('gives the start of a value written with no spaces around `=`', () => {
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse('[node name="R" type="Node2D"]\nvisible=false\n', simpleCreator, { onProperty });

      expect(onProperty.mock.calls[0]![0].valueStart).toEqual({ line: 2, column: 8 });
    });

    it('passes ownerType=undefined where the section names no type', () => {
      const content = `[gd_scene format=3]

[node name="Root" index="0"]
visible = true
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      // index= node has no type attribute: ownerType undefined
      expect(onProperty).toHaveBeenCalledExactlyOnceWith({
        section: 'node',
        ownerType: undefined,
        key: 'visible',
        value: 'true',
        line: 4,
        column: 0,
        keyEnd: { line: 4, column: 7 },
        valueStart: { line: 4, column: 10 },
        endLine: 4,
        isMultiline: false,
        stored: { key: 'visible', value: 'true' },
      });
    });

    it('records no property after the header, where Godot reads no body', () => {
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();
      const onError = vi.fn<NonNullable<ParseObserver['onError']>>();

      parser.parse('[gd_scene format=3]\nconfig = 1\n', simpleCreator, { onProperty, onError });

      expect(onProperty).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ line: 2, column: 1 }));
    });

    it("takes a [resource] body's ownerType from the [gd_resource] header", () => {
      const content = `[gd_resource type="Environment" load_steps=2 format=3]

[sub_resource type="Sky" id="Sky_1"]
radiance_size = 2

[resource]
background_mode = 1
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenNthCalledWith(1, {
        section: 'sub_resource',
        ownerType: 'Sky',
        key: 'radiance_size',
        value: '2',
        line: 4,
        column: 0,
        keyEnd: { line: 4, column: 13 },
        valueStart: { line: 4, column: 16 },
        endLine: 4,
        isMultiline: false,
        stored: { key: 'radiance_size', value: '2' },
      });
      expect(onProperty).toHaveBeenNthCalledWith(2, {
        section: 'resource',
        ownerType: 'Environment',
        key: 'background_mode',
        value: '1',
        line: 7,
        column: 0,
        keyEnd: { line: 7, column: 15 },
        valueStart: { line: 7, column: 18 },
        endLine: 7,
        isMultiline: false,
        stored: { key: 'background_mode', value: '1' },
      });
    });

    it("reports a [resource] heading's own section kind", () => {
      const onSectionStart = vi.fn<NonNullable<ParseObserver['onSectionStart']>>();

      parser.parse('[gd_resource type="Curve" format=3]\n\n[resource]\n', simpleCreator, {
        onSectionStart,
      });

      expect(onSectionStart).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ type: 'resource' }),
        'resource',
        3,
        expect.anything()
      );
    });

    it('leaves ownerType undefined when the header declares no type', () => {
      const content = `[gd_resource format=3]

[resource]
background_mode = 1
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenCalledWith({
        section: 'resource',
        ownerType: undefined,
        key: 'background_mode',
        value: '1',
        line: 4,
        column: 0,
        keyEnd: { line: 4, column: 15 },
        valueStart: { line: 4, column: 18 },
        endLine: 4,
        isMultiline: false,
        stored: { key: 'background_mode', value: '1' },
      });
    });

    it('leaves ownerType undefined for a [resource] section with no header above it', () => {
      const content = `[resource]
background_mode = 1
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenCalledWith({
        section: 'resource',
        ownerType: undefined,
        key: 'background_mode',
        value: '1',
        line: 2,
        column: 0,
        keyEnd: { line: 2, column: 15 },
        valueStart: { line: 2, column: 18 },
        endLine: 2,
        isMultiline: false,
        stored: { key: 'background_mode', value: '1' },
      });
    });

    it('hands a deprecated spelling over as written, beside the pair the bag stores', () => {
      const content = `[gd_scene format=3]

[node name="Sprite" type="AnimatedSprite2D"]
frames = SubResource("sf")
`;
      const onProperty = vi.fn<NonNullable<ParseObserver['onProperty']>>();

      parser.parse(content, simpleCreator, { onProperty });

      expect(onProperty).toHaveBeenCalledWith({
        section: 'node',
        ownerType: 'AnimatedSprite2D',
        key: 'frames',
        value: 'SubResource("sf")',
        line: 4,
        column: 0,
        keyEnd: { line: 4, column: 6 },
        valueStart: { line: 4, column: 9 },
        endLine: 4,
        isMultiline: false,
        stored: { key: 'sprite_frames', value: 'SubResource("sf")' },
      });
    });

    it('gives each heading on one line its own columns', () => {
      const onSectionStart = vi.fn<NonNullable<ParseObserver['onSectionStart']>>();

      parser.parse('[node name="R" type="Node2D"] [node name="C" parent="."]\n', simpleCreator, {
        onSectionStart,
      });

      expect(onSectionStart.mock.calls.map((call) => call[3])).toEqual([
        { start: 0, end: 29 },
        { start: 30, end: 56 },
      ]);
    });

    it('fires onSectionStart for each section with its kind and line', () => {
      const content = `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://icon.png" id="1"]

[sub_resource type="BoxMesh" id="bm"]

[node name="Root" type="Node3D"]
`;
      const onSectionStart = vi.fn<NonNullable<ParseObserver['onSectionStart']>>();

      parser.parse(content, simpleCreator, { onSectionStart });

      expect(onSectionStart).toHaveBeenCalledTimes(4);
      expect(onSectionStart).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ type: 'gd_scene' }),
        'none',
        1,
        expect.anything()
      );
      expect(onSectionStart).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ type: 'ext_resource' }),
        'ext_resource',
        3,
        expect.anything()
      );
      expect(onSectionStart).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({ type: 'sub_resource' }),
        'sub_resource',
        5,
        expect.anything()
      );
      expect(onSectionStart).toHaveBeenNthCalledWith(
        4,
        expect.objectContaining({ type: 'node' }),
        'node',
        7,
        expect.anything()
      );
    });

    describe('onSectionBuilt', () => {
      it('hands over each built ext-resource, sub-resource and node with its heading line, the objects the scene holds', () => {
        const content = `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://icon.png" id="1"]

[sub_resource type="BoxMesh" id="bm"]
size = Vector3(1, 2, 3)

[node name="Root" type="Node3D"]

[node name="Child" type="Node3D" parent="."]
`;
        const onSectionBuilt = vi.fn<NonNullable<ParseObserver['onSectionBuilt']>>();

        const { scene, origins, seating } = parser.parse(content, simpleCreator, { onSectionBuilt });

        const root = scene.nodes[0]!;
        expect(onSectionBuilt.mock.calls).toEqual([
          [scene.externalResources[0], 3],
          [scene.internalResources[0], 5],
          [origins[0]!.node, 8],
          [origins[1]!.node, 10],
        ]);
        // Identity, not equality: the call hands over the objects a reader of the scene holds.
        // A node is the heading's own, and the scene holds its copy.
        expect(onSectionBuilt.mock.calls[0]![0]).toBe(scene.externalResources[0]);
        expect(onSectionBuilt.mock.calls[1]![0]).toBe(scene.internalResources[0]);
        expect(seating.seated.get(onSectionBuilt.mock.calls[2]![0] as RawNode)).toBe(root);
      });

      it("hands over a .tres file's [resource] body with its heading line, the object the scene holds", () => {
        const content = `[gd_resource type="Environment" format=3]

[resource]
background_mode = 1
`;
        const onSectionBuilt = vi.fn<NonNullable<ParseObserver['onSectionBuilt']>>();

        const { scene } = parser.parse(content, () => null, { onSectionBuilt });

        expect(onSectionBuilt.mock.calls).toEqual([[scene.mainResource, 3]]);
        expect(onSectionBuilt.mock.calls[0]![0]).toBe(scene.mainResource);
      });

      it("fires after the section's last property, a multi-line one included", () => {
        const content = `[node name="Title" type="Label"]
text = "first
second"
[node name="Next" type="Node3D" parent="."]
`;
        const events: string[] = [];

        parser.parse(content, simpleCreator, {
          onSectionStart: (heading) => events.push(`start ${heading.attributes.name}`),
          onProperty: ({ key }) => events.push(`property ${key}`),
          onSectionBuilt: (built) => events.push(`built ${'name' in built ? built.name : 'resource'}`),
        });

        expect(events).toEqual(['start Title', 'property text', 'built Title', 'start Next', 'built Next']);
      });

      it('never fires for a section that builds nothing, or for a node the creator declines', () => {
        const content = `[gd_scene format=3]

[editable path="Declined"]

[node name="Declined" type="Node3D"]
`;
        const onSectionBuilt = vi.fn<NonNullable<ParseObserver['onSectionBuilt']>>();

        parser.parse(content, () => null, { onSectionBuilt });

        expect(onSectionBuilt).not.toHaveBeenCalled();
      });
    });
  });
});

describe('TscnParserCore editable instances', () => {
  const parser = new TscnParserCore();
  const creator: NodeCreator<RawNode> = (heading, properties) => ({
    rawProperties: properties,
    name: heading.attributes.name || '',
    type: heading.attributes.type || '',
    parent: heading.attributes.parent,
    children: [],
  });

  it('lists the path of each [editable] heading, in file order', () => {
    const content = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[editable path="First"]
[editable path="First/Inner"]
`;

    expect(parser.parse(content, creator).scene.editableInstances).toEqual(['First', 'First/Inner']);
  });

  it('stores each path simplified, as the text loader does (resource_format_text.cpp:400)', () => {
    const content = `[node name="Root" type="Node3D"]

[editable path="./Wrapper/../First"]
`;

    expect(parser.parse(content, creator).scene.editableInstances).toEqual(['First']);
  });

  it('lists nothing for an [editable] heading without a path', () => {
    const content = `[node name="Root" type="Node3D"]

[editable]
`;

    expect(parser.parse(content, creator).scene.editableInstances).toBeUndefined();
  });

  it('leaves the field out of a scene with no [editable] heading', () => {
    expect(parser.parse(`[node name="Root" type="Node3D"]\n`, creator).scene).not.toHaveProperty(
      'editableInstances'
    );
  });
});

describe('the file values and heading order of a scan', () => {
  const content =
    '[gd_scene format=3]\n\n[node name="Root" instance=ExtResource("1")]\n\n' +
    '[connection signal="ready" from="." to="." method="go" binds=[Resource("res://a.tres")]]\n';

  it('records a headerless heading as a section and keeps later reads, including on its line', () => {
    const source =
      '[node name="Root" type="Node2D" x=ExtResource("first")] y=Resource("res://body.tres")\n' +
      '[node name="Child" parent="." instance=ExtResource("later")]';
    const { scene } = new TscnParserCore().parse(source, () => null);

    expect(scene.fileValues?.map(({ place, text }) => [place, text])).toEqual([
      ['section', 'ExtResource("first")'],
      ['node', 'Resource("res://body.tres")'],
      ['node', 'ExtResource("later")'],
    ]);
  });

  it('records later reads when only the header reading refuses a number id', () => {
    const source =
      '[node name="Root" instance=ExtResource(1) x=ExtResource("after")]\n' +
      'texture = Resource("res://body.tres")';
    const { scene } = new TscnParserCore().parse(source, () => null);

    expect(scene.fileValues?.map(({ place, text }) => [place, text])).toEqual([
      ['section', 'ExtResource(1)'],
      ['section', 'ExtResource("after")'],
      ['node', 'Resource("res://body.tres")'],
    ]);
  });

  it('records the end of a file with no tag at Godot’s line', () => {
    const { scene } = new TscnParserCore().parse('; first\n\t\n; last\n', () => null);

    expect(scene.headingStop).toMatchObject({ error: '', readBy: 'header', line: 4 });
  });

  it('keeps a multiline first-tag refusal before reading a later node', () => {
    const source =
      '[node name="Root"\n instance=ExtResource(1)]\n' +
      '[node name="Child" parent="." instance=ExtResource(2)]';
    const { scene } = new TscnParserCore().parse(source, () => null);

    expect(scene.headingStop).toMatchObject({
      error: 'Expected string as argument for Resource()',
      readBy: 'header',
      line: 2,
    });
  });

  it('records the first heading the loader refuses for its place, with its line', () => {
    const late =
      '[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n\n[sub_resource type="Resource" id="a"]\n';

    expect(new TscnParserCore().parse(late, () => null).scene.headingStop).toEqual({
      type: 'sub_resource',
      line: 5,
      reason: 'unknown tag',
    });
  });

  it('records no value after a heading line that does not parse', () => {
    const broken =
      '[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n\n[node name=A parent="."]\nm = ExtResource("1")\n';

    expect(new TscnParserCore().parse(broken, () => null).scene).not.toHaveProperty('fileValues');
  });

  it('reads an old-style number id in a heading, as `ext_func` reads it', () => {
    const oldStyle =
      '[gd_scene format=2]\n\n[ext_resource path="res://a.tscn" type="PackedScene" id=1]\n\n' +
      '[node name="Root" type="Node2D"]\n\n[node name="A" parent="." instance=ExtResource( 1 )]\n';

    expect(new TscnParserCore().parse(oldStyle, () => null).scene).not.toHaveProperty('headingStop');
  });

  it('keeps only the error, code and line of a heading that does not parse', () => {
    const broken = '[gd_scene format=3]\n\n[node name="Root" type=]\n';

    expect(new TscnParserCore().parse(broken, () => null).scene.headingStop).toEqual({
      error: "Expected value, got '']''",
      code: 'ERR_PARSE_ERROR',
      line: 3,
      readBy: 'opening tag',
    });
  });

  it('records no misplaced heading where each heading is in its place', () => {
    expect(new TscnParserCore().parse(content, () => null).scene).not.toHaveProperty('headingStop');
  });

  it('puts each value on the scene in file order, with its line and place', () => {
    const { scene } = new TscnParserCore().parse(content, () => null);

    expect(scene.fileValues).toEqual([
      {
        text: 'ExtResource("1")',
        line: 3,
        place: 'section',
        subResourcesNamed: 0,
        extResourcesBefore: 0,
        isOpeningTag: true,
        isHeadingField: true,
        skippedNewlines: [],
      },
      {
        text: '[Resource("res://a.tres")]',
        line: 5,
        place: 'binds',
        subResourcesNamed: 0,
        extResourcesBefore: 0,
        isOpeningTag: false,
        isHeadingField: true,
        skippedNewlines: [],
      },
    ]);
  });

  it('places a node body value, and the instance of a heading after a node, in the node', () => {
    const { scene } = new TscnParserCore().parse(
      `[node name="Root" type="Node2D"]
texture = ExtResource("2")

[node name="A" parent="." instance=ExtResource("1")]
`,
      () => null
    );

    expect(scene.fileValues?.map(({ text, place }) => [text, place])).toEqual([
      ['ExtResource("2")', 'node'],
      ['ExtResource("1")', 'node'],
    ]);
  });

  it('counts the [sub_resource] ids a value can name, its own section inside one', () => {
    const { scene } = new TscnParserCore().parse(
      `[sub_resource type="Resource" id="a"]
x = SubResource("b")

[sub_resource type="Resource" id="b"]
x = SubResource("a")

[node name="Root" type="Node2D"]
texture = SubResource("a")
`,
      () => null
    );

    expect(scene.fileValues?.map(({ subResourcesNamed }) => subResourcesNamed)).toEqual([1, 2, 2]);
  });

  it('records no value that names no resource, as it holds no read', () => {
    const { scene } = new TscnParserCore().parse(
      '[node name="Root" type="Node2D"]\nvisible = false\n',
      () => null
    );

    expect(scene).not.toHaveProperty('fileValues');
  });

  it('gives a value over several lines the line it starts on', () => {
    const { scene } = new TscnParserCore().parse(
      `[node name="Root" type="Node2D"]
metadata/x = [1,
Resource("res://a.tres")]
`,
      () => null
    );

    expect(scene.fileValues).toEqual([
      {
        text: '[1,\nResource("res://a.tres")]',
        line: 2,
        place: 'node',
        subResourcesNamed: 0,
        extResourcesBefore: 0,
        isOpeningTag: false,
        isHeadingField: false,
        skippedNewlines: [],
      },
    ]);
  });
});
