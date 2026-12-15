import { isZeroApprox } from '../../../../godot/math/math.js';
import { quaternionAngleTo, quaternionSlerp, type Quaternion } from '../../../../godot/math/quaternion.js';
import { storedReal } from '../../../../godot/math/real.js';
import { warnOnce } from '../../../../utils/warnOnce.js';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { boneOf } from '../shared/boneOf.js';
import type { LimitAngularVelocityModifier3DProperties } from './types.js';

// limit_angular_velocity_modifier_3d.cpp:287-303,326-398
function limitedBones(poses: BonePoses, { chains, exclude }: LimitAngularVelocityModifier3DProperties) {
  const joints = new Set<number>();
  chains.forEach((chain) => {
    const root = boneOf(poses, chain.rootBoneName, chain.rootBone);
    let bone = boneOf(poses, chain.endBoneName, chain.endBone);
    if (root < 0 || bone < 0) return;
    const path: number[] = [];
    // A malformed skeleton may contain a parent cycle.
    while (bone >= 0 && bone !== root && path.length < poses.boneCount) {
      path.push(bone);
      bone = poses.parentOf(bone);
    }
    if (bone !== root) {
      warnOnce(
        chain,
        'ancestry',
        `[LimitAngularVelocityModifier3D] Chains[${chain.index}]: End bone must be the same as or a child of root bone.`
      );
      return;
    }
    joints.add(root);
    for (let j = path.length - 1; j >= 0; j--) joints.add(path[j]!);
  });
  if (!exclude) return [...joints];
  const outside: number[] = [];
  for (let i = 0; i < poses.boneCount; i++) if (!joints.has(i)) outside.push(i);
  return outside;
}

// limit_angular_velocity_modifier_3d.cpp:400-427
export const readLimitAngularVelocityModifier: PoseModifierReader = (node) => {
  const properties = node.properties as LimitAngularVelocityModifier3DProperties;
  if (!properties.active) return null;
  let bones: number[] | undefined;
  return {
    influence: properties.influence,
    edit(poses) {
      // Validate even a still pose. The first update leaves its rotation unchanged.
      bones ??= limitedBones(poses, properties);
    },
    play() {
      const kept: Quaternion[] = [];
      return (poses, delta) => {
        bones ??= limitedBones(poses, properties);
        let turning = false;
        const limit = properties.max_angular_velocity * delta;
        for (let i = 0; i < bones.length; i++) {
          const bone = bones[i]!;
          const dest = poses.poseRotation(bone);
          const from = kept[i] ?? dest;
          const diff = quaternionAngleTo(from, dest);
          const reached = isZeroApprox(diff);
          turning ||= !reached && properties.max_angular_velocity !== 0 && limit < diff;
          const next = reached ? from : quaternionSlerp(from, dest, storedReal(Math.min(1, limit / diff)));
          kept[i] = next;
          poses.setPoseRotation(bone, next);
        }
        return turning;
      };
    },
  };
};
