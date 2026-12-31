import { describe, expect, it } from 'vitest';
import { runPass } from '../../../../r3f/liveSceneTree.testkit';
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
import { seatSpringBoneCollisions } from './collisionSeats';
import '../../../../r3f/nodes/index';

const COLLIDER = 'Root/Skeleton3D/Simulator/Collider';
const B1 = 'bone_name = "b1"\n';
const QUARTER_TURN = 'Quaternion(0, 0, 0.7071068, 0.7071068)';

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
}: SceneParts): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
${skeleton}${bones}${modifier}[node name="Simulator" type="SpringBoneSimulator3D" parent="${simulatorParent}"]
${simulator}[node name="Group" type="Node3D" parent="Skeleton3D/Simulator"]
[node name="Collider" type="${colliderType}" parent="${colliderParent}"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)
${collider}${laterModifier}`;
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
    const collider = `${B1}position_offset = Vector3(1, 0, 0)\nrotation_offset = ${QUARTER_TURN}\n`;
    expectTransform(seatOf({ collider })!.localUnder(null), HALF_Z, [0.5, 3.5, 0]);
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

  // skeleton_modifier_3d.cpp:119-121
  it('stands on its bone whatever the influence of its simulator', () => {
    expect(seatOf({ simulator: 'influence = 0.0\n' })).toBeDefined();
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
    ['it is a child of the skeleton', { colliderParent: 'Skeleton3D' }, 'Root/Skeleton3D/Collider'],
  ])('has no seat where %s', (_label, parts, path) => {
    expect(seatOf(parts, path)).toBeUndefined();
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
