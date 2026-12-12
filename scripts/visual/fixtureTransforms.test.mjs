import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkFixtureTransforms } from './fixtureTransforms.mjs';
import { GOLDEN_SCENES } from './scenes.mjs';

describe('checkFixtureTransforms', () => {
  const scenes = [{ file: 'unit-box-mesh.tscn' }];

  it.each([
    ['Node3D', 'position'],
    ['MeshInstance3D', 'rotation'],
    ['SpringArm3D', 'scale'],
  ])('rejects %s.%s before capture', (type, key) => {
    const read = () => `[gd_scene format=3]
[node name="Misplaced" type="${type}"]
${key} = Vector3(1, 2, 3)`;
    expect(() => checkFixtureTransforms(scenes, read)).toThrow(
      `unit-box-mesh.tscn:2 Misplaced (${type}) uses editor-only ${key}. Use transform = Transform3D(...)`
    );
  });

  it('accepts stored transforms, bone poses, 2D properties and resource properties', () => {
    const read = () => `[gd_scene format=3]
[sub_resource type="BoxMesh" id="Mesh"]
scale = Vector3(1, 2, 3)
[node name="Rig" type="Skeleton3D"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)
bones/0/position = Vector3(1, 2, 3)
bones/0/rotation = Quaternion(0, 0, 0, 1)
bones/0/scale = Vector3(1, 1, 1)
[node name="Sprite" type="Node2D" parent="."]
position = Vector2(1, 2)
rotation = 0.5
scale = Vector2(2, 3)`;
    expect(() => checkFixtureTransforms(scenes, read)).not.toThrow();
  });

  it('checks an instance override against the root type of the referenced scene', () => {
    const parent = 'integration-instanced-subscene.tscn';
    const read = (path) => {
      const source = readFileSync(path, 'utf8');
      return path.endsWith(parent)
        ? source.replace(/transform = Transform3D.*$/m, 'position = Vector3(1, 2, 3)')
        : source;
    };
    expect(() => checkFixtureTransforms([{ file: parent }], read)).toThrow(
      'CoinA (Area3D) uses editor-only position'
    );
  });

  it('checks the instanced file itself and overrides below its root', () => {
    const read = (path) =>
      path.endsWith('child.tscn')
        ? `[gd_scene format=3]
[node name="Child" type="Node2D"]
[node name="Mesh" type="MeshInstance3D" parent="."]
rotation = Vector3(1, 0, 0)`
        : `[gd_scene format=3]
[ext_resource type="PackedScene" path="child.tscn" id="child"]
[node name="Root" type="Node"]
[node name="Instance" parent="." instance=ExtResource("child")]
position = Vector2(10, 20)
[node name="Mesh" parent="Instance" index="0"]
scale = Vector3(1, 2, 3)`;
    expect(() => checkFixtureTransforms(scenes, read)).toThrow(
      /child.tscn:3 Mesh .*rotation.*\nunit-box-mesh.tscn:6 Mesh .*scale/
    );
  });

  it('accepts 2D overrides and stops at circular and external references', () => {
    const read = vi.fn((path) =>
      path.endsWith('child.tscn')
        ? `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://unit-box-mesh.tscn" id="cycle"]
[node name="Root" type="Sprite2D"]
[node name="Cycle" parent="." instance=ExtResource("cycle")]`
        : `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://child.tscn" id="child"]
[ext_resource type="PackedScene" path="user://external.tscn" id="outside"]
[node name="Root" instance=ExtResource("child")]
position = Vector2(2, 3)
[node name="Outside" parent="." instance=ExtResource("outside")]`
    );
    checkFixtureTransforms(scenes, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads each authored fixture once and leaves vendored golden scenes alone', () => {
    const read = vi.fn(() => '[gd_scene format=3]\n[node name="Root" type="Node3D"]');
    checkFixtureTransforms(
      [...scenes, ...scenes, { file: 'demos/3d/platformer/game.tscn' }, { file: 'dungeon.tscn' }],
      read
    );
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('unit-box-mesh.tscn'), 'utf8');
  });

  it('fails when a registered scene cannot be found', () => {
    expect(() => checkFixtureTransforms([{ file: 'missing-golden.tscn' }])).toThrow('missing-golden.tscn');
  });

  it('checks every registered authored visual fixture', () => {
    checkFixtureTransforms(GOLDEN_SCENES);
  }, 30000);
});
