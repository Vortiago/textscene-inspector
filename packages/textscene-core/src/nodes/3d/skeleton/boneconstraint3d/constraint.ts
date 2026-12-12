import { quaternionInverse, quaternionMultiply } from '../../../../godot/math/quaternion.js';
import {
  decomposeTransform3D,
  multiplyTransform3D,
  relativeTransform3D,
  transform3DFromQuaternionScale,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { vector3Div, vector3Sub } from '../../../../godot/math/vector.js';
import { ReferenceType } from '../../../../godot/scene/skeletonModifier.js';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import type { BoneConstraintSetting, BoneConstraint3DProperties } from './types.js';

type Reference = number | { node: Transform3D; skeleton: Transform3D };

type ConstraintEdit<T> = (
  poses: BonePoses,
  setting: T,
  applyBone: number,
  reference: Reference,
  influence: number
) => void;

// bone_constraint_3d.cpp:284-298
function boneOf(poses: BonePoses, name: string, index: number): number {
  if (name !== '') return poses.findBone(name);
  return index >= 0 && index < poses.boneCount ? index : -1;
}

/** @canonical Dispatch a BoneConstraint3D setting to its bone or node reference */
export function constraintReader<T extends BoneConstraintSetting>(
  apply: ConstraintEdit<T>
): PoseModifierReader {
  // bone_constraint_3d.cpp:300-332
  const reader: PoseModifierReader = (node, world) => {
    const { active, influence, settings } = node.properties as BoneConstraint3DProperties<T>;
    if (!active) return null;
    return {
      influence,
      edit(poses) {
        for (const setting of settings) {
          if (setting.amount <= 0) continue;
          const bone = boneOf(poses, setting.applyBoneName, setting.applyBone);
          if (bone < 0) continue;
          if (setting.referenceType === ReferenceType.BONE) {
            const reference = boneOf(poses, setting.referenceBoneName, setting.referenceBone);
            if (reference >= 0) apply(poses, setting, bone, reference, influence);
          } else if (setting.referenceNode) {
            const target = world.nodeGlobal(setting.referenceNode);
            if (target)
              apply(poses, setting, bone, { node: target, skeleton: world.skeletonGlobal }, influence);
          }
        }
      },
    };
  };
  reader.nodeTargets = (node) => {
    const { active, settings } = node.properties as BoneConstraint3DProperties<T>;
    return active
      ? settings
          .filter((s) => s.referenceType !== ReferenceType.BONE && s.referenceNode)
          .map((s) => s.referenceNode)
      : [];
  };
  return reader;
}

/** @canonical Resolve a copy or conversion reference in the apply parent's space or relative to rest */
export function referenceTransform(
  poses: BonePoses,
  bone: number,
  reference: Reference,
  relative: boolean
): Transform3D {
  // copy_transform_modifier_3d.cpp:370-396, convert_transform_modifier_3d.cpp:336-361
  if (typeof reference !== 'number') {
    const parent = poses.parentOf(bone);
    const space =
      parent < 0 ? reference.skeleton : multiplyTransform3D(reference.skeleton, poses.globalPose(parent));
    return relativeTransform3D(reference.node, space);
  }
  const pose = poses.pose(reference);
  if (!relative) return pose;
  const { rotation, scale } = decomposeTransform3D(pose);
  const rest = poses.rest(reference);
  const restParts = decomposeTransform3D(rest);
  return transform3DFromQuaternionScale(
    quaternionMultiply(quaternionInverse(restParts.rotation), rotation),
    vector3Div(scale, restParts.scale),
    vector3Sub(pose.origin, rest.origin)
  );
}
