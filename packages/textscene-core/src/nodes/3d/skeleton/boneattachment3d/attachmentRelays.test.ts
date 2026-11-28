import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { openScene } from '../../../../scene/openScene';
import { variant } from '../../../../scene/variant';
import { mountWithPlayer, objectAt, sceneRoot } from '../../../../r3f/testing/animationPlayback';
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
