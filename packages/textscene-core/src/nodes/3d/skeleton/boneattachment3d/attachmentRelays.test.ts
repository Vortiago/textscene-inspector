import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { openScene } from '../../../../scene/openScene';
import { variant } from '../../../../scene/variant';
import {
  mountWithPlayer,
  objectAt,
  sceneRoot,
  pauseAt,
  play,
  stop,
} from '../../../../r3f/testing/animationPlayback';
import '../../../../r3f/sceneLiveTree';
import { bindMeshesToSkeletons } from '../../skeleton3d/skeletonBindings';
import { liveTreeOfText, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { liveDrawnPatches, liveNodePatches } from '../../../../r3f/liveNodePatches';
import { readFixture } from '../../../../linter/testing/fixtureCheck';

const mixed = `[gd_scene format=3]
[sub_resource type="BoxMesh" id="Box"]
[sub_resource type="RibbonTrailMesh" id="Ribbon"]
shape = 0

[node name="Root" type="Node3D"]
[node name="A" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Source" type="BoneAttachment3D" parent="A"]
bone_idx = 0
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,3,0,0)
[node name="Seat" type="BoneAttachment3D" parent="A"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="A/Seat"]
remote_path = NodePath("../../../Holder")
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
[node name="B" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(4,0,0)
bones/1/name = "b1"
bones/2/name = "b2"
bones/3/name = "b3"
bones/4/name = "b4"
bones/5/name = "b5"
[node name="Holder" type="Node3D" parent="."]
[node name="Stand" type="MeshInstance3D" parent="Holder"]
mesh = SubResource("Box")
[node name="Driver" type="BoneAttachment3D" parent="Holder"]
use_external_skeleton = true
external_skeleton = NodePath("../../B")
transform = Transform3D(1,0,0,0,1,0,0,0,1,2,0,0)
bone_idx = 0
override_pose = true
[node name="Tip" type="BoneAttachment3D" parent="B"]
bone_idx = 0

[node name="Ribbon" type="MeshInstance3D" parent="."]
mesh = SubResource("Ribbon")
skeleton = NodePath("../B")
`;

it('draws a rider-carried relay target, its external driver, skin and sibling rider at their settled poses', async () => {
  const { renderer } = await mountWithPlayer(mixed, 'Root');
  const root = sceneRoot(renderer);
  for (const [name, x] of [
    ['Holder', 4],
    ['Stand', 4],
    ['Driver', 6],
    ['Tip', 6],
  ] as const) {
    expect(objectAt(root, name).getWorldPosition(new THREE.Vector3()).x).toBe(x);
  }
  const tree = liveTreeOfText(mixed);
  expect(runPass(bindMeshesToSkeletons, tree).get('Root/Ribbon')!.matrices[0]!.origin.x).toBe(6);
  const scene = openScene({
    source: mixed,
    provider: { loadResource: async () => null },
    rootScenePath: 'res://main.tscn',
  });
  const holder = scene.getNode('Holder');
  await vi.waitFor(async () =>
    expect(await holder.get('transform')).toEqual(variant('Transform3D(1,0,0,0,1,0,0,0,1,4,0,0)'))
  );
});

const passive = mixed.replace(
  /\[node name="Source"[\s\S]*?(?=\[node name="Seat")/,
  'bones/0/position = Vector3(3,0,0)\n'
);

const clip = `[sub_resource type="Animation" id="Move"]
resource_name = "move"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("A:b0")
tracks/0/keys = PackedFloat32Array(0,1,7,0,0,1,1,7,0,0)
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
`;
const player = `[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
`;

it.each(['held', 'playing'])(
  'transports a passive rider’s relay into a holder, skin and rider while %s',
  async (mode) => {
    const scene = passive.replace('[node name="Root"', clip + '[node name="Root"') + player;
    const { renderer } = await mountWithPlayer(scene, 'Root/Player');
    const root = sceneRoot(renderer);
    const mesh = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
    const positions = () => [
      ...['Seat', 'Holder', 'Stand', 'Driver', 'Tip'].map(
        (name) => objectAt(root, name).getWorldPosition(new THREE.Vector3()).x
      ),
      mesh.skeleton.boneMatrices![12],
    ];
    expect(positions()).toEqual([3, 4, 4, 6, 6, 6]);
    await play();
    if (mode === 'held') await pauseAt(0.1);
    await renderer.advanceFrames(1, 0.01);
    await renderer.advanceFrames(1, 0.01);
    expect(positions()).toEqual([7, 8, 8, 10, 10, 10]);
    await stop();
    expect(positions()).toEqual([3, 4, 4, 6, 6, 6]);
  }
);

function relayChain(hops: number, target: string, offset: number) {
  return Array.from(
    { length: hops },
    (_, i) =>
      `[node name="H${i}" type="Node3D" parent="."]
[node name="R" type="RemoteTransform3D" parent="H${i}"]
remote_path = NodePath("../../${i + 1 === hops ? target : 'H' + (i + 1)}")
transform = Transform3D(1,0,0,0,1,0,0,0,1,${i ? 0 : offset},0,0)
`
  ).join('');
}

it.each([
  [1, 4],
  [2, 2],
])('keeps the final rider or relay setter with %i hops', (hops, x) => {
  const rig = (name: string) => `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
`;
  const attachment = (name: string, parent: string) =>
    `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]\nbone_idx = 0\n`;
  const scene =
    mixed.slice(0, mixed.indexOf('[node name="B"')).replace('../../../Holder', '../../../B/Tip') +
    rig('B') +
    attachment('Driver', 'B') +
    'override_pose = true\n' +
    attachment('Tip', 'B') +
    rig('C') +
    attachment('DriveC', 'B/Tip') +
    'override_pose = true\nuse_external_skeleton = true\nexternal_skeleton = NodePath("../../../C")\n' +
    attachment('Receiver', 'C') +
    relayChain(hops, 'B/Driver', 2);
  const placed = runPass(liveNodePatches, liveTreeOfText(scene));
  for (const path of ['Root/B/Tip', 'Root/C/Receiver'])
    expect(placed.get(path)?.transform).toMatchObject({ origin: { x } });
  expect(placed.get('Root/B/Driver')?.transform).toMatchObject({ origin: { x: 2 } });
});

it('samples a driven modifier before the last relay reaches its reference node', () => {
  const scene =
    `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
override_pose = true
[node name="Tip" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
[node name="Copy" type="CopyTransformModifier3D" parent="Rig"]
influence = 0.5
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../Target")
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false
[node name="Target" type="Node3D" parent="."]
` + relayChain(5, 'Target', 3);
  const placed = runPass(liveNodePatches, liveTreeOfText(scene));
  expect(placed.get('Root/Target')?.transform).toMatchObject({ origin: { x: 3 } });
  expect(placed.get('Root/Rig/Tip')?.transform).toMatchObject({ origin: { x: 0 } });
});

it('preserves a disjoint relay cycle’s placed and drawn phases beside a driven rig', () => {
  const cycle = readFixture('unit-remote-transform-3d-cycle.tscn');
  const plain = liveTreeOfText(cycle);
  const together = liveTreeOfText(
    cycle +
      mixed
        .slice(mixed.indexOf('[node name="A"'), mixed.indexOf('[node name="Ribbon"'))
        .replace('mesh = SubResource("Box")', '')
  );
  for (const pass of [liveNodePatches, liveDrawnPatches]) {
    const before = runPass(pass, plain);
    const after = runPass(pass, together);
    for (const [path, patch] of before) expect(after.get(path)).toEqual(patch);
  }
});
