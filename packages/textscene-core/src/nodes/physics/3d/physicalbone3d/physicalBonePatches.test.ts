import { describe, expect, it } from 'vitest';
import { runPass, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { placedPropertiesOf } from '../../../../r3f/placedProperty';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import { NO_PATCHES } from '../../../../r3f/nodePatch';
import { withPhysicalBoneEntrySeats } from './physicalBoneSeats';
import type { Transform3D } from '../../../../godot/math/transform3d';
import {
  B1,
  BODY,
  BONES,
  expectPlaced,
  expectTransform,
  IDENTITY,
  QUARTER_Z,
  scene,
  STORED,
  treeOf,
  type SceneParts,
} from './physicalBoneScene.testkit';

/** A relay at the root, at (7, 0, 0), that pushes its global transform to `target`. */
function relayTo(target: string): string {
  return `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 0, 0)
remote_path = NodePath("../${target}")
`;
}

describe('the placed transform a reader gets for a PhysicalBone3D', () => {
  function placedTransformOf(parts: SceneParts) {
    const tree = treeOf(scene(parts));
    return placedPropertiesOf(tree, treeSnapshot(tree))(tree.at(BODY)!, 'transform');
  }

  it('reads the seat, not the stored transform', () => {
    const quarterZAtB1 = [...QUARTER_Z.flat(), 0.5, 2.5, 0];
    expect(placedTransformOf({ bone: B1 })).toMatchObject({
      value: quarterZAtB1.map((value) => expect.closeTo(value, 6)),
    });
  });

  it('reads nothing of its own where no simulator seats it (edge case)', () => {
    expect(placedTransformOf({ simulatorType: 'Node3D' })).toBeUndefined();
  });
});

describe('a RemoteTransform3D under a seated PhysicalBone3D', () => {
  // `remote_transform_3d.cpp:118-126`
  it('pushes the seat of the body to its remote node', () => {
    const sibling = `[node name="Relay" type="RemoteTransform3D" parent="Skeleton3D/Simulator/Body"]
remote_path = NodePath("../../../../Marker")
[node name="Marker" type="Node3D" parent="."]
`;
    expectPlaced({ bone: B1, sibling }, QUARTER_Z, [1.5, 4.5, 3], 'Root/Marker');
  });
});

describe('a RemoteTransform3D that targets a PhysicalBone3D', () => {
  // `physical_bone_3d.cpp:757-760`, `remote_transform_3d.cpp:118-126`
  it('moves a body that no simulator resets', () => {
    const parts = { simulator: 'active = false\n', bone: B1, sibling: relayTo('Skeleton3D/Simulator/Body') };
    expectPlaced(parts, IDENTITY, [6, -2, -3]);
  });

  it('loses to the reset of an active simulator', () => {
    expectPlaced({ bone: B1, sibling: relayTo('Skeleton3D/Simulator/Body') }, QUARTER_Z, [0.5, 2.5, 0]);
  });
});

describe('a PhysicalBone3D on a skeleton that a RemoteTransform3D moves', () => {
  it('seats a top_level body on the skeleton where the relay puts it', () => {
    const parts = { bone: 'bone_name = "b0"\ntop_level = true\n', sibling: relayTo('Skeleton3D') };
    expectPlaced(parts, IDENTITY, [7, 1.5, 0]);
  });
});

describe('a PhysicalBone3D on a skeleton beneath another seated PhysicalBone3D', () => {
  const NESTED = `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Arm" type="Skeleton3D" parent="."]
bones/0/name = "hand"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0)
bones/0/position = Vector3(0, 4, 0)
[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Arm"]
[node name="Hand" type="PhysicalBone3D" parent="Arm/Simulator"]
${STORED}bone_name = "hand"
[node name="Skeleton3D" type="Skeleton3D" parent="Arm/Simulator/Hand"]
${BONES}[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Arm/Simulator/Hand/Skeleton3D"]
[node name="Body" type="PhysicalBone3D" parent="Arm/Simulator/Hand/Skeleton3D/Simulator"]
bone_name = "b0"
top_level = true
`;

  // hand (0, 4, 0) * b0 (0, 1.5, 0), not the stored transform of Hand at (9, 9, 9).
  it('seats on the seat of the outer body', () => {
    const patches = runPass(liveNodePatches, treeOf(NESTED));
    const body = patches.get('Root/Arm/Simulator/Hand/Skeleton3D/Simulator/Body')?.transform as Transform3D;
    expectTransform(body, IDENTITY, [0, 5.5, 0]);
  });

  it('poses the skeleton from the seat of the outer body, for a modifier that reads a node', () => {
    const inner = 'Arm/Simulator/Hand/Skeleton3D';
    const reader = `[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 5, 6)
[node name="Copy" type="CopyTransformModifier3D" parent="${inner}"]
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../../../../Target")
settings/0/copy = 1
settings/0/relative = false
`;
    const simulator = `[node name="Simulator" type="PhysicalBoneSimulator3D" parent="${inner}"]`;
    const tree = treeOf(NESTED.replace(simulator, reader + simulator));
    const body = withPhysicalBoneEntrySeats(tree, NO_PATCHES).get(`Root/${inner}/Simulator/Body`)!;
    expectTransform(body.transform as Transform3D, IDENTITY, [4, 5, 6]);
  });
});
