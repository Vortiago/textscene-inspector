import { describe, expect, it, vi } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { TscnParser } from '../../../../parser/TscnParser';
import type { TscnNode } from '../../../../parser/types';
import type { ModifierWorld } from '../../skeleton3d/poseModifier';
import { applyModifiers, BonePoses, newBone, type PoseModifier } from '../../skeleton3d/skeletonPose';
import { globalPoseAtSimulator, readPhysicalBoneSimulator } from './simulatorPose';
import './index';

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

describe('readPhysicalBoneSimulator', () => {
  it('reads the pose at its place in the pass and writes none', () => {
    const node = simulator();
    const bones = poses();
    applyModifiers(bones, [readPhysicalBoneSimulator(node, WORLD)!, lift]);
    expect(globalPoseAtSimulator(bones, node, 0).origin.y).toBe(1);
    expect(bones.globalPose(0).origin.y).toBe(5);
  });

  it('copies no pose: it keeps the global poses the pass reads after it when nothing writes', () => {
    const node = simulator();
    const bones = poses();
    const copy = vi.spyOn(bones, 'copy');
    applyModifiers(bones, [readPhysicalBoneSimulator(node, WORLD)!]);
    expect(copy).not.toHaveBeenCalled();
    expect(globalPoseAtSimulator(bones, node, 0)).toBe(bones.globalPose(0));
  });

  it('marks its edit as one that modifies no skeleton', () => {
    expect(readPhysicalBoneSimulator(simulator(), WORLD)?.readsOnly).toBe(true);
  });

  // skeleton_modifier_3d.cpp:119-121
  it('takes no place in the pass while inactive', () => {
    expect(readPhysicalBoneSimulator(simulator('active = false'), WORLD)).toBeNull();
  });
});

describe('globalPoseAtSimulator', () => {
  it('answers the global pose the poses hold where the simulator ran no pass over them', () => {
    const bones = poses();
    expect(globalPoseAtSimulator(bones, simulator(), 0)).toBe(bones.globalPose(0));
  });

  it('answers the identity for a bone past the last at the simulator (edge case)', () => {
    const node = simulator();
    const bones = poses();
    applyModifiers(bones, [readPhysicalBoneSimulator(node, WORLD)!]);
    expect(globalPoseAtSimulator(bones, node, 3)).toEqual(identityTransform3D());
  });

  it('keeps the pose of each simulator over one skeleton apart', () => {
    const first = simulator();
    const second = simulator();
    const bones = poses();
    applyModifiers(bones, [
      readPhysicalBoneSimulator(first, WORLD)!,
      lift,
      readPhysicalBoneSimulator(second, WORLD)!,
    ]);
    expect(globalPoseAtSimulator(bones, first, 0).origin.y).toBe(1);
    expect(globalPoseAtSimulator(bones, second, 0).origin.y).toBe(5);
  });
});
