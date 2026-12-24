import { expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { translated } from '../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { variant } from '../../../scene/variant';
import { mountRuntimePlayers, mountWithPlayer, play, sceneRoot } from '../../testing/animationPlayback';
import { settleLoads } from '../../testing/settleLoads';
import { worldPosition } from './glbGraph.testkit';

import '../../nodes/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';
import '../../../nodes/3d/meshinstance3d/index';
import '../../../nodes/3d/remotetransform3d/index';

const FILE = 'res://model.glb';

/** The joints `Hip` and `Knee`, which hold the meshes `Held` and `Grip`. */
const TWO_ATTACHMENTS = nodesGlb(
  [
    { name: 'Hip', translation: [0, 1, 0], children: [1, 2] },
    { name: 'Held', mesh: 0 },
    { name: 'Knee', translation: [0, 1, 0], children: [3] },
    { name: 'Grip', mesh: 0 },
    { name: 'Skinned', mesh: 0, skin: 0 },
  ],
  { skins: [{ joints: [0, 2] }] }
);

/** A track of `Move` that holds the node at `path` at y 5. */
const atY5 = (path: string, index: number) => `tracks/${index}/type = "position_3d"
tracks/${index}/path = NodePath("${path}")
tracks/${index}/keys = PackedFloat32Array(0, 1, 0, 5, 0, 1, 1, 0, 5, 0)
`;

/** `move` takes the bone `Pivot` from x 0 to x 8 in one second, with the relay that points at `target`. */
const riderScene = (target: string, nodes: string, tracks = '') => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[sub_resource type="Animation" id="Move"]
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Rig:Pivot")
tracks/0/keys = PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 8, 0, 0)
${tracks}
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Pivot"
bones/1/name = "Pushed"
[node name="Hand" type="BoneAttachment3D" parent="Rig"]
bone_name = "Pivot"
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Rig/Hand"]
transform = ${translated(0, 7, 0)}
remote_path = NodePath("../../../${target}")
[node name="Push" type="BoneAttachment3D" parent="Rig"]
bone_name = "Pushed"
bone_idx = 1
override_pose = true
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
${nodes}`;

it('keeps an attachment where a paused clip holds it when a write seats another attachment', async () => {
  const text = riderScene(
    'Model/Skeleton3D/Hip',
    `[node name="Rig2" type="Skeleton3D" parent="."]
bones/0/name = "Other"
[node name="Knee" parent="Model/Skeleton3D"]
external_skeleton = NodePath("../../../Rig2")
use_external_skeleton = true
bone_idx = 0`
  );
  const { root, call, set, renderer } = await mountRuntimePlayers(text, { [FILE]: TWO_ATTACHMENTS });
  await settleLoads();
  const originsAfter = async (delta: number) => {
    await ReactThreeTestRenderer.act(async () => {
      await renderer.advanceFrames(1, delta);
      await renderer.advanceFrames(1, 0);
    });
    root.updateMatrixWorld(true);
    return [worldPosition(root, 'Held'), worldPosition(root, 'Grip')];
  };
  await call('Player', 'play', 'move');
  await originsAfter(0);
  expect(await originsAfter(0.25)).toEqual([
    [2, 7, 0],
    [0, 0, 0],
  ]);
  await call('Player', 'pause');
  await originsAfter(0);
  await set('Rig2', 'position', variant('Vector3(0, 3, 0)'));
  expect(await originsAfter(0)).toEqual([
    [2, 7, 0],
    [0, 3, 0],
  ]);
});

it('draws a node one notification behind its bone at the pose a clip gives it', async () => {
  const text = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[sub_resource type="BoxMesh" id="Box"]
[sub_resource type="Animation" id="Move"]
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Model/Skeleton3D:Hip")
tracks/0/keys = PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 8, 0, 0)
${atY5('Model/Skeleton3D/Hip/Held', 1)}${atY5('Model/Skeleton3D/Hip/Added', 2)}
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Added" type="MeshInstance3D" parent="Model/Skeleton3D/Hip"]
mesh = SubResource("Box")
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D/Hip"]
remote_path = NodePath("../../../../Follower")
[node name="Follower" type="Node3D" parent="."]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Pushed"
[node name="Push" type="BoneAttachment3D" parent="Rig"]
bone_name = "Pushed"
bone_idx = 0
override_pose = true
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}`;
  const { root, call, renderer } = await mountRuntimePlayers(text, { [FILE]: TWO_ATTACHMENTS });
  await settleLoads();
  const originsAfter = async (delta: number) => {
    await ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, delta)));
    root.updateMatrixWorld(true);
    const xy = (name: string) => worldPosition(root, name).slice(0, 2);
    return { Hip: xy('Hip'), Held: xy('Held'), Added: xy('Added') };
  };
  await call('Player', 'play', 'move');
  await originsAfter(0);
  expect(await originsAfter(0.25)).toEqual({ Hip: [2, 0], Held: [0, 5], Added: [0, 5] });
  expect(await originsAfter(0.25)).toEqual({ Hip: [4, 0], Held: [2, 5], Added: [2, 5] });
  await call('Player', 'pause');
  expect(await originsAfter(0)).toEqual({ Hip: [4, 0], Held: [4, 5], Added: [4, 5] });
  await call('Player', 'stop');
  await originsAfter(0);
  expect(await originsAfter(0)).toEqual({ Hip: [0, 0], Held: [0, 5], Added: [0, 5] });
});

// The expected value is measured in Godot 4.6.3.
it('keeps the keyed position of a node under a baked root scale when its relay writes no position', async () => {
  const nested = nodesGlb([
    { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
    { name: 'Child', mesh: 0, translation: [0, 1, 0] },
  ]);
  const glb = await createGLBMesh(nested, NO_SIDECAR);
  applyRootScale(glb, { scale: 2, bake: true });
  const target = 'Model/Body/Child';
  const text = riderScene(target, '', atY5(target, 1)).replace(
    /remote_path = .*/,
    '$&\nupdate_position = false'
  );
  const { renderer } = await mountWithPlayer(text, 'Root/Player', {
    seed: (fake) => seedGlbInstance(fake, FILE, glb),
  });
  await settleLoads();
  await play();
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(1, 0.25);
    await renderer.advanceFrames(1, 0);
  });
  const root = sceneRoot(renderer);
  root.updateMatrixWorld(true);
  expect(worldPosition(root, 'Child')).toEqual([3, 5, 0]);
});

it('stands a skinned mesh in world space when an edit makes it top_level during a clip', async () => {
  const text = riderScene(
    'Follower',
    `[node name="Follower" type="Node3D" parent="."]
[node name="Held" parent="Rig/Hand" instance=ExtResource("1")]
`
  ).replace('[node name="Model" parent="." instance=ExtResource("1")]\n', '');
  const body = '[node name="Body" parent="Rig/Hand/Held/Armature/Skeleton3D"]\ntop_level = true\n';
  const glb = await createGLBMesh(skinnedRigGlb([0, 0.5, 0]), NO_SIDECAR);
  const { renderer, update } = await mountWithPlayer(text, 'Root/Player', {
    seed: (fake) => seedGlbInstance(fake, FILE, glb),
  });
  await settleLoads();
  await play();
  const advance = async (delta: number) =>
    ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, delta)));
  await advance(0.25);
  await advance(0.25);
  await ReactThreeTestRenderer.act(async () => update(text + body));
  await advance(0);
  const mesh = sceneRoot(renderer).getObjectByName('Body')!;
  expect(godotMatrixWorld(mesh, new THREE.Matrix4()).elements.slice(12, 15)).toEqual([0, 0, 0]);
});
