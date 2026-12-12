import type { BonePoses } from '../../skeleton3d/skeletonPose.js';

// bone_constraint_3d.cpp:284-298, two_bone_ik_3d.cpp:509-530
/** @canonical Resolve a modifier's bone name before its index */
export function boneOf(poses: BonePoses, name: string, index: number): number {
  if (name !== '') return poses.findBone(name);
  return index >= 0 && index < poses.boneCount ? index : -1;
}
