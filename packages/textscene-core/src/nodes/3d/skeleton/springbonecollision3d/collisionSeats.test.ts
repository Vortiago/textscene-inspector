import { describe, expect, it, vi } from 'vitest';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import { liveTreeOfText, runPass, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { placedPropertiesOf } from '../../../../r3f/placedProperty';
import {
  BONES,
  COPY,
  expectTransform,
  HALF_Z,
  IDENTITY,
  QUARTER_Z,
  treeOf,
} from '../../../physics/3d/physicalbone3d/physicalBoneScene.testkit';
import { animatedPose } from '../../testing/animatedPose.testkit';
import type { BoneSeat } from '../../skeleton3d/useSeatedGroup';
import { seatSpringBoneCollisions, withCollisionSeats } from './collisionSeats';
import '../../../../r3f/nodes/index';

const COLLIDER = 'Root/Skeleton3D/Simulator/Collider';
const B1 = 'bone_name = "b1"\n';
const QUARTER_TURN_X = 'Quaternion(0.7071068, 0, 0, 0.7071068)';

interface SceneParts {
  skeleton?: string;
  bones?: string;
  simulator?: string;
  simulatorParent?: string;
  collider?: string;
  colliderParent?: string;
  colliderType?: string;
  modifier?: string;
  laterModifier?: string;
  after?: string;
}

/** b1 stands at (0.5, 2.5, 0) with a quarter turn about Z, in a skeleton at (1, 2, 3). */
function scene({
  skeleton = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)\n',
  bones = BONES,
  simulator = '',
  simulatorParent = 'Skeleton3D',
  collider = B1,
  colliderParent = 'Skeleton3D/Simulator',
  colliderType = 'SpringBoneCollisionSphere3D',
  modifier = '',
  laterModifier = '',
  after = '',
}: SceneParts): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Plain" type="Node3D" parent="."]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
${skeleton}${bones}${modifier}[node name="Simulator" type="SpringBoneSimulator3D" parent="${simulatorParent}"]
${simulator}[node name="Group" type="Node3D" parent="${simulatorParent}/Simulator"]
[node name="Collider" type="${colliderType}" parent="${colliderParent}"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)
${collider}${laterModifier}${after}`;
}

function seatOf(parts: SceneParts, path = COLLIDER): BoneSeat | undefined {
  return runPass(seatSpringBoneCollisions, treeOf(scene(parts))).get(path);
}

describe('the seat of a collider under an active SpringBoneSimulator3D', () => {
  it.each(['Sphere', 'Capsule', 'Plane'])('stands a %s collider on the pose of its bone', (shape) => {
    const seat = seatOf({ colliderType: `SpringBoneCollision${shape}3D` })!;
    expectTransform(seat.localUnder(null), QUARTER_Z, [0.5, 2.5, 0]);
    expect(seat.posePath).toBe('Root/Skeleton3D');
  });

  it('turns both offsets with the bone', () => {
    const collider = `${B1}position_offset = Vector3(1, 0, 0)\nrotation_offset = ${QUARTER_TURN_X}\n`;
    // The quarter turn about Z of the bone, then the one about X in its space.
    const turned = [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ] as const;
    expectTransform(seatOf({ collider })!.localUnder(null), turned, [0.5, 3.5, 0]);
  });

  // spring_bone_collision_3d.cpp:146
  it('does not scale the position offset with the bone', () => {
    const seat = seatOf({
      bones: `${BONES}bones/1/scale = Vector3(2, 2, 2)\n`,
      collider: `${B1}position_offset = Vector3(1, 0, 0)\n`,
    })!;
    const doubled = [
      [0, -2, 0],
      [2, 0, 0],
      [0, 0, 2],
    ] as const;
    expectTransform(seat.localUnder(null), doubled, [0.5, 3.5, 0]);
  });

  it('takes the bone index where the file writes no name', () => {
    expectTransform(seatOf({ collider: 'bone = 0\n' })!.localUnder(null), IDENTITY, [0, 1.5, 0]);
  });

  // spring_bone_collision_3d.cpp:61-69, 185-192
  it('takes the bone of its name where the stored index is stale', () => {
    expectTransform(seatOf({ collider: `${B1}bone = 0\n` })!.localUnder(null), QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('cancels the transform of its simulator', () => {
    const seat = seatOf({ simulator: 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 5)\n' })!;
    expectTransform(seat.localUnder(null), QUARTER_Z, [0.5, 2.5, -5]);
  });

  it('stands on the global transform of the bone when it is top level', () => {
    const seat = seatOf({ collider: `${B1}top_level = true\n` })!;
    expectTransform(seat.localUnder(null), QUARTER_Z, [1.5, 4.5, 3]);
  });

  it('reads the pose after the modifiers before the simulator', () => {
    expectTransform(seatOf({ modifier: COPY })!.localUnder(null), HALF_Z, [-1, 2, 0]);
  });

  it('reads the pose before the modifiers after the simulator', () => {
    expectTransform(seatOf({ laterModifier: COPY })!.localUnder(null), QUARTER_Z, [0.5, 2.5, 0]);
  });

  it.each([
    ['an inheriting scene', '[node name="Root" instance=ExtResource("1")]\n', '', 'Root'],
    [
      'a scene that edits its instance',
      '[node name="Main" type="Node3D"]\n[node name="Rig" parent="." instance=ExtResource("1")]\n',
      'Rig/',
      'Main/Rig',
    ],
  ])('reads the pose at its simulator where %s names the bone', (_label, instance, parent, root) => {
    const base = scene({ collider: '', laterModifier: COPY });
    const over = `[gd_scene load_steps=2 format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="1"]
${instance}[node name="Collider" parent="${parent}Skeleton3D/Simulator" index="1"]
${B1}`;
    const tree = liveTreeOfText(over, { 'res://base.tscn': base });
    const seat = runPass(seatSpringBoneCollisions, tree).get(`${root}/Skeleton3D/Simulator/Collider`)!;
    expectTransform(seat.localUnder(null), QUARTER_Z, [0.5, 2.5, 0]);
  });

  // skeleton_modifier_3d.cpp:119-121
  it('stands on its bone whatever the influence of its simulator', () => {
    const seat = seatOf({ simulator: 'influence = 0.0\n' })!;
    expectTransform(seat.localUnder(null), QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('follows the pose a clip writes on its bone', () => {
    const pose = animatedPose('b0', { position: { x: 0, y: 3, z: 0 } });
    expectTransform(seatOf({})!.localUnder(pose), QUARTER_Z, [0.5, 4, 0]);
  });
});

describe('a collider that keeps its own transform', () => {
  it.each<[string, SceneParts, string?]>([
    ['its simulator is inactive', { simulator: 'active = false\n' }],
    ['it names no bone', { collider: '' }],
    ['its skeleton has no such bone', { collider: 'bone_name = "ghost"\nbone = 1\n' }],
    ['its index is past the last bone', { collider: 'bone = 2\n' }],
    [
      'it is no direct child of the simulator',
      { colliderParent: 'Skeleton3D/Simulator/Group' },
      'Root/Skeleton3D/Simulator/Group/Collider',
    ],
    [
      'its simulator is under no skeleton',
      { simulatorParent: 'Plain', colliderParent: 'Plain/Simulator' },
      'Root/Plain/Simulator/Collider',
    ],
    ['it is a child of the skeleton', { colliderParent: 'Skeleton3D' }, 'Root/Skeleton3D/Collider'],
  ])('has no seat where %s', (_label, parts, path) => {
    expect(seatOf(parts, path)).toBeUndefined();
  });
});

describe('what reads a seated collider', () => {
  /** A relay under `parent`, 7 along X from it, that pushes its global transform to the root's `target`. */
  const relay = (
    parent: string,
    up: string,
    target: string
  ) => `[node name="Relay" type="RemoteTransform3D" parent="${parent}"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 0, 0)
remote_path = NodePath("${up}/${target}")
`;
  const patchesOf = (parts: SceneParts) => runPass(liveNodePatches, treeOf(scene(parts)));

  it('answers the seat for its transform, not the stored one', () => {
    const tree = treeOf(scene({}));
    const quarterZAtB1 = [...QUARTER_Z.flat(), 0.5, 2.5, 0];
    expect(placedPropertiesOf(tree, treeSnapshot(tree))(tree.at(COLLIDER)!, 'transform')).toMatchObject({
      value: quarterZAtB1.map((value) => expect.closeTo(value, 6)),
    });
  });

  // spring_bone_collision_3d.cpp:140-151, remote_transform_3d.cpp:118-126
  it('gives a RemoteTransform3D beneath it the place on the bone', () => {
    const marker = '[node name="Marker" type="Node3D" parent="."]\n';
    const after = relay('Skeleton3D/Simulator/Collider', '../../../..', 'Marker') + marker;
    const pushed = patchesOf({ after }).get('Root/Marker')?.transform as Transform3D;
    expectTransform(pushed, QUARTER_Z, [1.5, 11.5, 3]);
  });

  it('puts it back on its bone after a RemoteTransform3D that targets it', () => {
    const after = relay('.', '..', 'Skeleton3D/Simulator/Collider');
    const placed = patchesOf({ after }).get(COLLIDER)?.transform as Transform3D;
    expectTransform(placed, QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('patches nothing where no simulator seats it (edge case)', () => {
    expect(patchesOf({ simulator: 'active = false\n' }).has(COLLIDER)).toBe(false);
  });
});

describe('withCollisionSeats', () => {
  const HIDDEN = { visible: false };

  it('lays the seat over the patch a collider has', () => {
    const patch = withCollisionSeats(treeOf(scene({})), new Map([[COLLIDER, HIDDEN]])).get(COLLIDER)!;
    expect(patch.visible).toBe(false);
    expectTransform(patch.transform as Transform3D, QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('seats on the skeleton where a patch moves it', () => {
    const moved = { transform: { ...identityTransform3D(), origin: { x: 7, y: 0, z: 0 } } };
    const tree = treeOf(scene({ collider: `${B1}top_level = true\n` }));
    const patch = withCollisionSeats(tree, new Map([['Root/Skeleton3D', moved]])).get(COLLIDER)!;
    expectTransform(patch.transform as Transform3D, QUARTER_Z, [7.5, 2.5, 0]);
  });

  it('seats on a skeleton beneath another collider where that one stands', () => {
    const inner = 'Root/Skeleton3D/Simulator/Collider/Inner';
    const after = `[node name="Inner" type="Skeleton3D" parent="Skeleton3D/Simulator/Collider"]
${BONES}[node name="Simulator" type="SpringBoneSimulator3D" parent="Skeleton3D/Simulator/Collider/Inner"]
[node name="Collider" type="SpringBoneCollisionSphere3D" parent="Skeleton3D/Simulator/Collider/Inner/Simulator"]
bone_name = "b0"
top_level = true
`;
    const patch = withCollisionSeats(treeOf(scene({ after })), new Map()).get(`${inner}/Simulator/Collider`)!;
    // The outer collider at (1.5, 4.5, 3) turns b0 at (0, 1.5, 0) a quarter about Z.
    expectTransform(patch.transform as Transform3D, QUARTER_Z, [0, 4.5, 3]);
  });

  it('poses a skeleton beneath another collider where that one stands, for a modifier that reads a node', () => {
    const inner = 'Skeleton3D/Simulator/Collider/Inner';
    const after = `[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 5, 6)
[node name="Inner" type="Skeleton3D" parent="Skeleton3D/Simulator/Collider"]
${BONES}[node name="Copy" type="CopyTransformModifier3D" parent="${inner}"]
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../../../../Target")
settings/0/copy = 1
settings/0/relative = false
[node name="Simulator" type="SpringBoneSimulator3D" parent="${inner}"]
[node name="Collider" type="SpringBoneCollisionSphere3D" parent="${inner}/Simulator"]
bone_name = "b0"
top_level = true
`;
    const path = `Root/${inner}/Simulator/Collider`;
    const patch = withCollisionSeats(treeOf(scene({ after })), new Map()).get(path)!;
    // The modifier puts b0 on the Target.
    expectTransform(patch.transform as Transform3D, QUARTER_Z, [4, 5, 6]);
  });

  it('asks for no bindings where no collider names a bone', () => {
    const attachments = vi.fn();
    withCollisionSeats(treeOf(scene({ collider: '' })), new Map(), attachments);
    expect(attachments).not.toHaveBeenCalled();
  });

  it('hands back the same patches where no collider has a seat (edge case)', () => {
    const placed = new Map([[COLLIDER, HIDDEN]]);
    expect(withCollisionSeats(treeOf(scene({ collider: '' })), placed)).toBe(placed);
  });
});

describe('a seat over a second pass', () => {
  it('is the same object where nothing it reads changed', () => {
    const content = scene({});
    const tree = treeOf(content);
    const [first, second] = [
      runPass(seatSpringBoneCollisions, tree),
      runPass(seatSpringBoneCollisions, tree),
    ];
    expect(second.get(COLLIDER)).toBe(first.get(COLLIDER));
  });
});
