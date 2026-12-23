import { describe, expect, it } from 'vitest';
import { Linter } from './Linter.js';
import './index.js';

const subResource = (type: string, property: string) =>
  `[gd_scene format=3]

[sub_resource type="${type}" id="1"]
${property}

[node name="Root" type="Node"]
`;
const node = (type: string, property: string) =>
  `[gd_scene format=3]

[node name="Root" type="${type}"]
${property}
`;

const ANIMATION = `{
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"walk",
"speed": 5.0
}`;
const CONNECTION = `{
"from_node": &"A",
"from_port": 0,
"to_node": &"B",
"to_port": 0
}`;
const BUNDLE = `{
"names": PackedStringArray("Root", "Node"),
"variants": [],
"node_count": 1,
"nodes": PackedInt32Array(-1, -1, 1, 0, -1, 0, 0),
"conn_count": 0,
"conns": PackedInt32Array(),
"version": 3
}`;

const lint = (content: string) => new Linter().lint(content);

describe('Linter on a value over several lines', () => {
  it.each([
    [
      'SpriteFrames.animations',
      subResource('SpriteFrames', `animations = [${ANIMATION.replace('"speed": 5.0', '"fps": 5.0')}]`),
      '"speed" key in animation 0',
    ],
    [
      'PackedScene._bundled',
      subResource('PackedScene', `_bundled = ${BUNDLE.replace('"conn_count": 0,\n', '')}`),
      'no "conn_count" key',
    ],
    ['GraphEdit.connections', node('GraphEdit', `connections = [${CONNECTION},\n5]`), 'int at index 1'],
    ['Label.text', node('Label', `text = [\n"a"\n]`), 'must be a quoted string'],
    ['Node2D.position', node('Node2D', 'position = Vector3(\n1,\n2,\n3\n)'), 'Vector2'],
  ])('reports what Godot refuses of %s', (_property, content, message) => {
    expect(lint(content)).toMatchObject([
      { severity: 'error', location: { line: 4 }, message: expect.stringContaining(message) },
    ]);
  });

  it.each([
    ['SpriteFrames.animations', subResource('SpriteFrames', `animations = [${ANIMATION}, ${ANIMATION}]`)],
    ['PackedScene._bundled', subResource('PackedScene', `_bundled = ${BUNDLE}`)],
    ['GraphEdit.connections', node('GraphEdit', `connections = Array[Dictionary]([${CONNECTION}])`)],
    ['Label.text', node('Label', 'text = "a \\"b\\"\n[c]\nd"')],
    ['Shader.code', subResource('Shader', 'code = "shader_type spatial;\n\nvoid fragment() {\n}\n"')],
    ['Node2D.position', node('Node2D', 'position = Vector2(\n1,\n2\n)')],
  ])('takes %s as Godot writes or reads it', (_property, content) => {
    expect(lint(content)).toEqual([]);
  });
});
