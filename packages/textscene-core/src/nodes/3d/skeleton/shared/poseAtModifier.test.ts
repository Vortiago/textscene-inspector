import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { TscnParser } from '../../../../parser/TscnParser';
import type { TscnNode } from '../../../../parser/types';
import type { ModifierWorld } from '../../skeleton3d/poseModifier';
import { applyModifiers, BonePoses, newBone, type PoseModifier } from '../../skeleton3d/skeletonPose';
import { globalPoseAtModifier, readPoseAtModifier } from './poseAtModifier';
import '../physicalbonesimulator3d/index';

const WORLD: ModifierWorld = { skeletonGlobal: identityTransform3D(), nodeGlobal: () => null };

/** The simulator node of a scene that writes `properties` on it. */
function simulator(properties = ''): TscnNode {
  const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="Skeleton3D" type="Skeleton3D"]
[node name="Simulator" type="PhysicalBoneSimulator3D" parent="."]
${properties}`);
  return scene.nodes[0]!.children[0]!;
}

function poses(): BonePoses {
  return new BonePoses([{ ...newBone('b0'), position: { x: 0, y: 1, z: 0 } }], false);
}

/** Moves b0 to (0, 5, 0), as a modifier after the simulator would. */
const lift: PoseModifier = { influence: 1, edit: (bones) => bones.setPosePosition(0, { x: 0, y: 5, z: 0 }) };

describe('readPoseAtModifier', () => {
  it('reads the pose at its place in the pass and writes none', () => {
    const node = simulator();
    const bones = poses();
    applyModifiers(bones, [readPoseAtModifier(node, WORLD)!, lift]);
    expect(globalPoseAtModifier(bones, node, 0).origin.y).toBe(1);
    expect(bones.globalPose(0).origin.y).toBe(5);
  });

  it('keeps the global poses the pass reads after it when nothing writes', () => {
    const node = simulator();
    const bones = poses();
    applyModifiers(bones, [readPoseAtModifier(node, WORLD)!]);
    expect(globalPoseAtModifier(bones, node, 0)).toBe(bones.globalPose(0));
  });

  it('marks its edit as one that modifies no skeleton', () => {
    expect(readPoseAtModifier(simulator(), WORLD)?.readsOnly).toBe(true);
  });

  // skeleton_modifier_3d.cpp:119-121
  it('takes no place in the pass while inactive', () => {
    expect(readPoseAtModifier(simulator('active = false'), WORLD)).toBeNull();
  });
});

describe('globalPoseAtModifier', () => {
  it('answers the global pose the poses hold where the simulator ran no pass over them', () => {
    const bones = poses();
    expect(globalPoseAtModifier(bones, simulator(), 0)).toBe(bones.globalPose(0));
  });

  it('answers the identity for a bone past the last at the simulator (edge case)', () => {
    const node = simulator();
    const bones = poses();
    applyModifiers(bones, [readPoseAtModifier(node, WORLD)!]);
    expect(globalPoseAtModifier(bones, node, 3)).toEqual(identityTransform3D());
  });

  it('keeps the pose of each simulator over one skeleton apart', () => {
    const first = simulator();
    const second = simulator();
    const bones = poses();
    applyModifiers(bones, [readPoseAtModifier(first, WORLD)!, lift, readPoseAtModifier(second, WORLD)!]);
    expect(globalPoseAtModifier(bones, first, 0).origin.y).toBe(1);
    expect(globalPoseAtModifier(bones, second, 0).origin.y).toBe(5);
  });
});
