import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkAuthoredFixtureTransforms, checkCaptureFixtureTransforms } from './fixtureTransforms.mjs';
import { GOLDEN_SCENES } from './scenes.mjs';

describe('fixture transforms', () => {
  const scenes = [{ file: 'unit-box-mesh.tscn' }];

  it.each([
    ['Node3D', 'position'],
    ['MeshInstance3D', 'rotation'],
    ['SpringArm3D', 'scale'],
    ['Node3D', 'basis'],
    ['Node3D', 'quaternion'],
    ['Node3D', 'rotation_degrees'],
    ['Node3D', 'global_transform'],
    ['Node3D', 'global_position'],
    ['Node3D', 'global_rotation'],
    ['Node3D', 'global_rotation_degrees'],
    ['Node3D', 'global_basis'],
  ])('rejects %s.%s before capture', (type, key) => {
    const read = () => `[gd_scene format=3]
[node name="Misplaced" type="${type}"]
${key} = Vector3(1, 2, 3)`;
    expect(() => checkCaptureFixtureTransforms(scenes, { read })).toThrow(
      `unit-box-mesh.tscn:2 Misplaced (${type}) uses nonstored ${key}. Use transform = Transform3D(...)`
    );
  });

  it.each([
    [
      'stored transforms',
      `[node name="Root" type="Node3D"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)
rotation_order = 1
rotation_edit_mode = 1`,
    ],
    [
      'bone poses',
      `[node name="Rig" type="Skeleton3D"]
bones/0/position = Vector3(1, 2, 3)
bones/0/rotation = Quaternion(0, 0, 0, 1)
bones/0/scale = Vector3(1, 1, 1)`,
    ],
    [
      '2D properties',
      `[node name="Sprite" type="Node2D"]
position = Vector2(1, 2)
rotation = 0.5
scale = Vector2(2, 3)`,
    ],
    [
      'resource properties',
      `[sub_resource type="BoxMesh" id="Mesh"]
scale = Vector3(1, 2, 3)
[node name="Root" type="Node3D"]`,
    ],
  ])('accepts %s', (_, body) => {
    checkCaptureFixtureTransforms(scenes, { read: () => `[gd_scene format=3]\n${body}` });
  });

  it.each([
    ['integration-instanced-subscene.tscn', 'CoinA (Area3D)'],
    ['unit-glb-skeleton-override.tscn', 'Sword (Node3D)'],
  ])('checks the first overridden transform in %s against the imported type', (parent, node) => {
    const read = (path, encoding) => {
      const source = readFileSync(path, encoding);
      return path.endsWith(parent)
        ? source.replace(/transform = Transform3D.*$/m, 'position = Vector3(1, 2, 3)')
        : source;
    };
    expect(() => checkCaptureFixtureTransforms([{ file: parent }], { read })).toThrow(
      `${node} uses nonstored position`
    );
  });

  it.each(['child.tscn', 'res://Child.TSCN'])(
    'rejects a deep override whose parent exists only inside %s',
    (ref) => {
      const read = (path) =>
        path.endsWith(ref.replace('res://', ''))
          ? `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Pivot" type="Node3D" parent="."]
[node name="Mesh" type="MeshInstance3D" parent="Pivot"]`
          : `[gd_scene format=3]
[ext_resource type="PackedScene" path="${ref}" id="child"]
[node name="Root" type="Node"]
[node name="Instance" parent="." instance=ExtResource("child")]
[node name="Mesh" parent="Instance/Pivot"]
position = Vector3(1, 2, 3)`;
      expect(() => checkCaptureFixtureTransforms(scenes, { read })).toThrow(
        'Mesh (MeshInstance3D) uses nonstored position'
      );
    }
  );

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
    expect(() => checkCaptureFixtureTransforms(scenes, { read })).toThrow(
      /child.tscn:3 Mesh .*rotation.*\nunit-box-mesh.tscn:6 Mesh .*scale/
    );
  });

  const instance = (path) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${path}" id="child"]
[node name="Root" instance=ExtResource("child")]
position = Vector2(2, 3)`;

  it('accepts 2D overrides', () => {
    const read = (path) =>
      path.endsWith('child.tscn')
        ? '[gd_scene format=3]\n[node name="Root" type="Sprite2D"]'
        : instance('res://child.tscn');
    checkCaptureFixtureTransforms(scenes, { read });
  });

  it.each(['res://unit-box-mesh.tscn', 'user://external.tscn'])('stops at %s', (ref) => {
    const read = vi.fn(() => instance(ref));
    checkCaptureFixtureTransforms(scenes, { read });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each(['user://external.tscn', 'res://../external.tscn'])(
    'checks the local type without reading %s',
    (ref) => {
      const read = vi.fn(
        () => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${ref}" id="child"]
[node name="Root" type="Node3D" instance=ExtResource("child")]
position = Vector3(1, 2, 3)`
      );
      expect(() => checkCaptureFixtureTransforms(scenes, { read })).toThrow(
        'Root (Node3D) uses nonstored position'
      );
      expect(read).toHaveBeenCalledTimes(1);
    }
  );

  it('accepts an authored fixture with a stored pose', () => {
    expect(checkAuthoredFixtureTransforms(scenes)).toEqual([]);
  });

  it('allows a missing instance while authoring', () => {
    expect(checkAuthoredFixtureTransforms([{ file: 'test-missing-external-scene.tscn' }])).toEqual([]);
  });

  it('checks the declared type when authoring a fixture with a missing instance', () => {
    const file = 'test-missing-external-scene.tscn';
    const read = (path) =>
      readFileSync(path, 'utf8').replace(
        /^\[node name="ExternalNode".*$/m,
        '$&\nposition = Vector3(1, 2, 3)'
      );
    expect(checkAuthoredFixtureTransforms([{ file }], { read })).toEqual([
      expect.stringContaining(`${file}:7 ExternalNode (Node3D) uses nonstored position`),
    ]);
  });

  it('reports the referring heading when a local instance file is missing', () => {
    const file = 'test-missing-external-scene.tscn';
    expect(() => checkCaptureFixtureTransforms([{ file }])).toThrow(
      /test-missing-external-scene.tscn:7 ExternalNode references missing scene subscenes.child.tscn/
    );
  });

  it('reads each authored fixture once and leaves vendored golden scenes alone', () => {
    const read = vi.fn(() => '[gd_scene format=3]\n[node name="Root" type="Node3D"]');
    checkCaptureFixtureTransforms(
      [...scenes, ...scenes, { file: 'demos/3d/platformer/game.tscn' }, { file: 'dungeon.tscn' }],
      { read }
    );
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('unit-box-mesh.tscn'), 'utf8');
  });

  it('fails when a registered scene cannot be found', () => {
    expect(() => checkCaptureFixtureTransforms([{ file: 'missing-golden.tscn' }])).toThrow(
      'missing-golden.tscn'
    );
  });

  it('checks every registered authored visual fixture', () => {
    checkCaptureFixtureTransforms(GOLDEN_SCENES);
  }, 30000);
});
