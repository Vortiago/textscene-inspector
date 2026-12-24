import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { fileBytes } from '@textscene/dev-kit';
import { PAIR_AND_EYE_GLTF } from '../testing/gltfModel.testkit';
import { renderInspector } from './inspector.testkit';

const LAMP = `[gd_scene format=3]

[node name="ceiling_lamp" type="Node3D"]

[node name="plafoniera" type="MeshInstance3D" parent="."]
`;

const ROOM = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://ceiling_lamp.tscn" id="3_as5ck"]

[node name="RoomGeometry" type="Node3D"]

[node name="ceiling_lamp" parent="." instance=ExtResource("3_as5ck")]

[node name="InlineNode" type="Node3D" parent="."]
`;

const FILES = { 'res://ceiling_lamp.tscn': LAMP };

/** Rig, its mesh Torso, and Arm below Torso. */
const RIG_GLB = fileBytes(join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-glb-rig.glb'));

describe('<NodeDetailsPanel> over an instance', () => {
  it('shows a node inside an instanced scene once the scene loads', async () => {
    await renderInspector(ROOM, 'RoomGeometry/ceiling_lamp/plafoniera', { files: FILES });

    expect(screen.getByRole('heading', { name: 'plafoniera' })).toBeTruthy();
    expect(screen.getByText('RoomGeometry/ceiling_lamp/plafoniera')).toBeTruthy();
  });

  it('shows a node the host file adds beside the instance', async () => {
    await renderInspector(ROOM, 'RoomGeometry/InlineNode', { files: FILES });
    expect(screen.getByRole('heading', { name: 'InlineNode' })).toBeTruthy();
  });

  it("shows an instance root by the class of its scene's root and the scene it instances", async () => {
    const coin = `[gd_scene format=3]\n\n[node name="Coin" type="Area3D"]\n`;
    const level = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://coin.tscn" id="7_coin"]

[node name="Level" type="Node3D"]

[node name="Coin1" parent="." instance=ExtResource("7_coin")]
`;
    await renderInspector(level, 'Level/Coin1', { files: { 'res://coin.tscn': coin } });

    expect(screen.getByText('Area3D')).toBeTruthy();
    expect(await screen.findByText('res://coin.tscn')).toBeTruthy();
  });

  it('shows the texture the host file sets over the one its instance sets, under an id both files hold', async () => {
    const sprite = `[gd_scene format=3]

[ext_resource type="Texture2D" path="res://inner.png" id="1"]

[node name="Sprite" type="Sprite2D"]
texture = ExtResource("1")
`;
    const hero = `[gd_scene format=3]

[ext_resource type="Texture2D" path="res://outer.png" id="1"]
[ext_resource type="PackedScene" path="res://sprite.tscn" id="2"]

[node name="Hero" instance=ExtResource("2")]
texture = ExtResource("1")
`;
    await renderInspector(hero, 'Hero', { files: { 'res://sprite.tscn': sprite } });

    expect(await screen.findByText('res://outer.png')).toBeTruthy();
    expect(screen.queryByText('res://inner.png')).toBeNull();
  });
});

describe('<NodeDetailsPanel> copy node path inside an instance', () => {
  async function copyFor(source: string, selected: string, files: Record<string, string | ArrayBuffer>) {
    const onCopyNodePath = vi.fn();
    await renderInspector(source, selected, { files, onCopyNodePath });
    await act(async () => screen.getByRole('button', { name: 'Copy node path' }).click());
    return onCopyNodePath;
  }

  it('copies the path through the instance node', async () => {
    const copied = await copyFor(ROOM, 'RoomGeometry/ceiling_lamp/plafoniera', FILES);
    expect(copied).toHaveBeenCalledExactlyOnceWith('ceiling_lamp/plafoniera');
  });

  it('copies the path Godot gives a node of an instanced glTF', async () => {
    const body = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://rig.glb" id="1_rig"]

[node name="Root" type="Node3D"]

[node name="Body" parent="." instance=ExtResource("1_rig")]
`;
    const copied = await copyFor(body, 'Root/Body/Rig/Torso', { 'res://rig.glb': RIG_GLB });
    expect(copied).toHaveBeenCalledExactlyOnceWith('Body/Rig/Torso');
  });
});

const SKIN_FILES = {
  'res://skin.glb': fileBytes(
    join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-glb-skeleton.glb')
  ),
};

it('shows the imported frame when the root scene inherits a GLB', async () => {
  await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://skin.glb" id="skin"]
[node name="WrapperRoot" instance=ExtResource("skin")]`,
    'WrapperRoot/Armature/Skeleton3D',
    { files: SKIN_FILES, rootScenePath: 'res://wrapper.tscn' }
  );
  expect(await screen.findByText('Transform:')).toBeTruthy();
  expect(screen.getByText('Visible:')).toBeTruthy();
  expect(screen.queryByText('Bones:')).toBeNull();
});

it('shows the imported skeleton and its authored transform', async () => {
  const { scene } = await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://skin.glb" id="skin"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("skin")]
[node name="Skeleton3D" parent="Model/Armature" index="0"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)
visible = false
[editable path="Model"]`,
    'Root/Model/Armature/Skeleton3D',
    { files: SKIN_FILES }
  );
  const node = scene.getNode('Model/Armature/Skeleton3D');
  expect(node.type).toBe('Skeleton3D');
  expect(await node.call('get_owner')).toBe(scene.getNode('Model'));
  expect(await node.get('visible')).toBe(false);
  expect(await screen.findByText(/Transform3D.*7, 0, 0/)).toBeTruthy();
  expect(screen.getByText('false')).toBeTruthy();
  expect(screen.queryByText('Bones:')).toBeNull();
});

it('shows the bones of an authored skeleton attached under an imported skeleton', async () => {
  const { scene } = await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://skin.glb" id="skin"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("skin")]
[node name="Rig" type="Skeleton3D" parent="Model/Armature/Skeleton3D"]
bones/0/name = "Pivot"
bones/1/name = "Other"
[editable path="Model"]`,
    'Root/Model/Armature/Skeleton3D/Rig',
    { files: SKIN_FILES }
  );
  const rig = scene.getNode('Model/Armature/Skeleton3D/Rig');
  expect(await rig.call('get_owner')).toBe(scene.getNode('.'));
  expect(await screen.findByText('Bones:')).toBeTruthy();
  expect(screen.getByText('2')).toBeTruthy();
});

it.each([
  ['1, 2, 3', ''],
  [
    '4, 5, 6',
    `[node name="Hip" parent="Model/Armature/Skeleton3D"]
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,4,5,6)`,
  ],
])('shows the imported attachment at (%s)', async (origin, override) => {
  await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://skin.glb" id="skin"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("skin")]
[node name="Skeleton3D" parent="Model/Armature"]
bones/0/position = Vector3(1, 2, 3)
${override}
[editable path="Model"]`,
    'Root/Model/Armature/Skeleton3D/Hip',
    { files: SKIN_FILES }
  );
  expect(await screen.findByText(`Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${origin})`)).toBeTruthy();
});

it('keeps the imported transform when an attachment drives the pose without a transform override', async () => {
  const file = 'unit-glb-skeleton-bones.glb';
  const path = join(import.meta.dirname, '../../../../scenes/fixtures/meshes', file);
  await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://meshes/${file}" id="skin"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("skin")]
[node name="Sword" parent="Model/Skeleton3D"]
override_pose = true
[editable path="Model"]`,
    'Root/Model/Skeleton3D/Sword',
    {
      files: {
        [`res://meshes/${file}`]: fileBytes(path),
        [`res://meshes/${file}.import`]: readFileSync(path + '.import', 'utf8'),
      },
    }
  );
  expect(await screen.findByText('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.5, 0.5, 0)')).toBeTruthy();
});

describe('a camera inside an instanced glTF', () => {
  const source = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://eye.gltf" id="eye"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("eye")]
[node name="Own" type="Camera3D" parent="."]
[editable path="Model"]`;
  const options = { files: { 'res://eye.gltf': PAIR_AND_EYE_GLTF }, hasPreviewCamera: true };

  it('shows its import values', async () => {
    await renderInspector(source, 'Root/Model/Eye', options);
    expect(await screen.findByText('FOV:')).toBeTruthy();
    expect(screen.getByText('40.1°')).toBeTruthy();
  });

  it('has no Preview box, as no view can draw through it', async () => {
    await renderInspector(source, 'Root/Model/Eye', options);
    await screen.findByText('FOV:');
    expect(screen.queryByRole('checkbox', { name: 'Preview' })).toBeNull();
  });

  it('leaves the Preview box of a camera of the scene', async () => {
    await renderInspector(source, 'Root/Own', options);
    expect(await screen.findByRole('checkbox', { name: 'Preview' })).toBeTruthy();
  });
});

it('lists the override that a heading sets on a mesh inside an instanced glTF', async () => {
  await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://pair.gltf" id="pair"]
[ext_resource type="Material" path="res://red.tres" id="red"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("pair")]
[node name="Pair" parent="Model"]
surface_material_override/1 = ExtResource("red")`,
    'Root/Model/Pair',
    { files: { 'res://pair.gltf': PAIR_AND_EYE_GLTF } }
  );
  expect(await screen.findByText('res://red.tres')).toBeTruthy();
});

it('counts no library in the scene files for the AnimationPlayer that a glTF clip makes', async () => {
  const clip = fileBytes(
    join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-morph-quad-animated.glb')
  );
  await renderInspector(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://clip.glb" id="clip"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("clip")]
[editable path="Model"]`,
    'Root/Model/AnimationPlayer',
    { files: { 'res://clip.glb': clip } }
  );
  expect(await screen.findByText('0 in the scene files')).toBeTruthy();
});
