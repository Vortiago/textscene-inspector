import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { contextOver, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { debugLooks } from './debugLook';
import './index';

const YELLOW = 'debug_color = Color(1, 1, 0, 1)';
const RED = 'debug_color = Color(1, 0, 0, 1)';
const NO_FILL = 'debug_fill = false';

const yellow = { r: 1, g: 1, b: 0, a: 1 };
const red = { r: 1, g: 0, b: 0, a: 1 };

const parse = (source: string, path?: string) => new TscnParser().parse(source, path);

/** The looks of a scene, by the live path of each node. */
function looksIn(main: string, scenes: Record<string, string> = {}) {
  const parsed = parse(main);
  const loaded = Object.fromEntries(
    Object.entries(scenes).map(([path, source]) => [path, parse(source, path)])
  );
  const tree = liveTreeOf(parsed.nodes, contextOver(parsed, loaded));
  return Object.fromEntries(debugLooks(tree, treeSnapshot(tree)));
}

const shapeNode = (name: string, properties: string) => `
[node name="${name}" type="CollisionShape3D" parent="."]
shape = SubResource("Box")
${properties}
`;

const twoOnOneShape = (first: string, second: string) =>
  looksIn(`[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
[node name="Root" type="Node3D"]
${shapeNode('A', first)}${shapeNode('B', second)}`);

/** A scene whose one shape has `resource`, and a main scene with two instances of it that store `own`. */
function twoInstances(resource: string, own: string) {
  const part = `[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
${resource}
[node name="Part" type="CollisionShape3D"]
shape = SubResource("Box")
${shapeNode('Below', '')}`;
  return looksIn(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[node name="Root" type="Node3D"]
[node name="First" parent="." instance=ExtResource("part")]
${own}
[node name="Second" parent="." instance=ExtResource("part")]
`,
    { 'res://part.tscn': part }
  );
}

describe('debugLooks', () => {
  // collision_shape_3d.cpp:200-209, :252-262
  it.each([
    ['the last colour stored', YELLOW, RED, { color: red }],
    ['a colour and a fill stored on two nodes', YELLOW, NO_FILL, { color: yellow, isFilled: false }],
    ['a colour stored on the first node alone', YELLOW, '', { color: yellow }],
    ['a colour stored on the last node alone', '', YELLOW, { color: yellow }],
    ['a fill stored again', NO_FILL, 'debug_fill = true', { isFilled: true }],
    ['nothing stored', '', '', {}],
    ['a colour stored on a disabled node', YELLOW, `disabled = true\n${RED}`, { color: red }],
  ])('gives both nodes of one shape %s', (_case, first, second, look) => {
    expect(twoOnOneShape(first, second)).toEqual({ 'Root/A': look, 'Root/B': look });
  });

  it('keeps nodes of two shapes apart', () => {
    const looks = looksIn(`[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
[sub_resource type="BoxShape3D" id="Other"]
[node name="Root" type="Node3D"]
${shapeNode('A', YELLOW)}
[node name="B" type="CollisionShape3D" parent="."]
shape = SubResource("Other")
`);
    expect(looks).toEqual({ 'Root/A': { color: yellow }, 'Root/B': {} });
  });

  it('keeps one id of two scenes apart', () => {
    const looks = looksIn(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[sub_resource type="BoxShape3D" id="Box"]
[node name="Root" type="Node3D"]
${shapeNode('A', YELLOW)}
[node name="Part" parent="." instance=ExtResource("part")]
`,
      {
        'res://part.tscn': `[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
[node name="Part" type="Node3D"]
${shapeNode('B', '')}`,
      }
    );
    expect(looks).toEqual({ 'Root/A': { color: yellow }, 'Root/Part/B': {} });
  });

  it('shares the shape of a scene between its instances', () => {
    const look = { color: yellow };
    expect(twoInstances('', YELLOW)).toEqual({
      'Root/First': look,
      'Root/First/Below': look,
      'Root/Second': look,
      'Root/Second/Below': look,
    });
  });

  // packed_scene.cpp:701-729
  it('gives each instance a copy of a shape that is local to its scene', () => {
    expect(twoInstances('resource_local_to_scene = true', YELLOW)).toEqual({
      'Root/First': { color: yellow },
      'Root/First/Below': { color: yellow },
      'Root/Second': {},
      'Root/Second/Below': {},
    });
  });

  // packed_scene.cpp:227-231, :261-265, :492
  it.each([
    ['the root of the instance', YELLOW, ''],
    ['a node inside the instance', '', `[node name="Mid" parent="First"]\n${YELLOW}`],
  ])('takes a colour the outer scene sets on %s over one stored inside it', (_case, onRoot, inside) => {
    const part = `[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
[node name="Part" type="CollisionShape3D"]
shape = SubResource("Box")
${shapeNode('Mid', '')}${shapeNode('Below', RED)}`;
    const looks = looksIn(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[node name="Root" type="Node3D"]
[node name="First" parent="." instance=ExtResource("part")]
${onRoot}
${inside}
`,
      { 'res://part.tscn': part }
    );
    expect(looks).toEqual({
      'Root/First': { color: yellow },
      'Root/First/Mid': { color: yellow },
      'Root/First/Below': { color: yellow },
    });
  });

  // packed_scene.cpp:707-712
  it('keeps a local shape set on the root of an instance apart from the same shape on another node', () => {
    const looks = looksIn(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[sub_resource type="BoxShape3D" id="Box"]
resource_local_to_scene = true
[node name="Root" type="Node3D"]
${shapeNode('A', YELLOW)}
[node name="First" parent="." instance=ExtResource("part")]
shape = SubResource("Box")
${RED}
`,
      { 'res://part.tscn': '[gd_scene format=3]\n[node name="Part" type="CollisionShape3D"]\n' }
    );
    expect(looks).toEqual({ 'Root/A': { color: yellow }, 'Root/First': { color: red } });
  });

  // packed_scene.cpp:707
  it('shares a local shape with a node its scene adds below an instance, in each copy of the scene', () => {
    const looks = looksIn(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://middle.tscn" id="middle"]
[node name="Root" type="Node3D"]
[node name="First" parent="." instance=ExtResource("middle")]
[node name="Second" parent="." instance=ExtResource("middle")]
`,
      {
        'res://middle.tscn': `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[sub_resource type="BoxShape3D" id="Box"]
resource_local_to_scene = true
[node name="Middle" type="Node3D"]
${shapeNode('A', YELLOW)}
[node name="Part" parent="." instance=ExtResource("part")]
[node name="B" type="CollisionShape3D" parent="Part"]
shape = SubResource("Box")
`,
        'res://part.tscn': '[gd_scene format=3]\n[node name="Part" type="Node3D"]\n',
      }
    );
    expect(looks).toMatchObject({
      'Root/First/Part/B': { color: yellow },
      'Root/Second/Part/B': { color: yellow },
    });
    expect(looks['Root/First/Part/B']).not.toBe(looks['Root/Second/Part/B']);
  });

  it('shares a shape that the main scene keeps local', () => {
    const looks = looksIn(`[gd_scene format=3]
[sub_resource type="BoxShape3D" id="Box"]
resource_local_to_scene = true
[node name="Root" type="Node3D"]
${shapeNode('A', YELLOW)}${shapeNode('B', '')}`);
    expect(looks).toEqual({ 'Root/A': { color: yellow }, 'Root/B': { color: yellow } });
  });
});
