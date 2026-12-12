import { isZeroApprox } from '../../../../godot/math/math.js';
import {
  normalizedQuaternion,
  QUATERNION_IDENTITY,
  quaternionFromAxisAngle,
  quaternionInverse,
  quaternionMultiply,
  quaternionXformInverse,
  type Quaternion,
} from '../../../../godot/math/quaternion.js';
import {
  affineInverseTransform3D,
  decomposeTransform3D,
  multiplyTransform3D,
  transform3DXform,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import {
  VECTOR3_ZERO,
  vector3Add,
  vector3IsEqualApprox,
  vector3Length,
  vector3Scaled,
  vector3Sub,
  vector3Unit as unit,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { quaternionArc } from '../../../../godot/variant/construct/rotations.js';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { boneOf } from '../shared/boneOf.js';
import { boneAxis, localPoseRotation, swing } from '../shared/ik.js';
import { poleRoll, solveChain } from './solve.js';
import type { TwoBoneSetting, TwoBoneIK3DProperties } from './types.js';

// two_bone_ik_3d.cpp:732-747
function chainRest(poses: BonePoses, root: number, bone: number, mutable: boolean): Transform3D | null {
  const rests = poses.rig.globalRests;
  if (!mutable) return rests[bone]!;
  let rest = {
    ...rests[root]!,
    origin: vector3Add(vector3Sub(rests[root]!.origin, poses.rest(root).origin), poses.pose(root).origin),
  };
  const path: number[] = [];
  for (let i = bone; i >= 0 && i !== root; i = poses.parentOf(i)) {
    if (path.length >= poses.boneCount) return null;
    path.push(i);
  }
  for (const index of path.reverse()) {
    rest = multiplyTransform3D(rest, { ...poses.rest(index), origin: poses.pose(index).origin });
  }
  return rest;
}

interface Joint {
  forward: Vector3;
  length: number;
}

// two_bone_ik_3d.cpp:642-668
function joint(poses: BonePoses, bone: number, axis: Vector3): Joint | null {
  if (vector3IsEqualApprox(axis, VECTOR3_ZERO)) return null;
  const rotation = decomposeTransform3D(poses.rig.globalRests[bone]!).rotation;
  return {
    forward: unit(quaternionXformInverse(rotation, axis)),
    length: vector3Length(axis.x, axis.y, axis.z),
  };
}

// two_bone_ik_3d.h:146-179
function turn(parent: Quaternion, local: Quaternion, forward: Vector3, delta: Vector3) {
  const global = normalizedQuaternion(quaternionMultiply(parent, local));
  const to = unit(quaternionXformInverse(global, unit(delta)));
  const rotation = quaternionMultiply(local, swing(quaternionArc(forward, to), forward));
  return { local: rotation, global: normalizedQuaternion(quaternionMultiply(parent, rotation)) };
}

function solve(poses: BonePoses, setting: TwoBoneSetting, mutable: boolean, target: Vector3, pole: Vector3) {
  const root = boneOf(poses, setting.rootBoneName, setting.rootBone);
  const middle = boneOf(poses, setting.middleBoneName, setting.middleBone);
  const end = setting.useVirtualEnd ? middle : boneOf(poses, setting.endBoneName, setting.endBone);
  if (root < 0 || middle < 0 || end < 0 || (setting.useVirtualEnd && isZeroApprox(setting.endBoneLength)))
    return;

  // two_bone_ik_3d.cpp:612-642
  const rootRest = chainRest(poses, root, root, mutable);
  const middleRest = chainRest(poses, root, middle, mutable);
  const endRest = chainRest(poses, root, end, mutable);
  if (!rootRest || !middleRest || !endRest) return;
  let endpoint = endRest.origin;
  if (setting.extendEndBone && setting.endBoneLength > 0) {
    const axis = boneAxis(poses, end, setting.endBoneDirection, mutable);
    if (!vector3IsEqualApprox(axis, VECTOR3_ZERO))
      endpoint = transform3DXform(endRest, vector3Scaled(axis, setting.endBoneLength));
  }
  const upper = joint(poses, root, vector3Sub(middleRest.origin, rootRest.origin));
  const lower = joint(poses, middle, vector3Sub(endpoint, middleRest.origin));
  if (!upper || !lower) return;
  const chain = solveChain(poses.globalPose(root).origin, target, pole, upper.length, lower.length);
  if (!chain) return;

  const parent = poses.parentOf(root);
  const parentPose =
    parent < 0 ? QUATERNION_IDENTITY : decomposeTransform3D(poses.globalPose(parent)).rotation;
  const rootTurn = turn(
    parentPose,
    decomposeTransform3D(poses.pose(root)).rotation,
    upper.forward,
    vector3Sub(chain.middle, chain.root)
  );
  const relative = quaternionMultiply(
    quaternionInverse(decomposeTransform3D(poses.globalPose(root)).rotation),
    decomposeTransform3D(poses.globalPose(middle)).rotation
  );
  const middleTurn = turn(rootTurn.global, relative, lower.forward, vector3Sub(chain.end, chain.middle));

  // two_bone_ik_3d.h:219-231
  const angle = poleRoll(setting, chain, middleTurn.global);
  let rootLocal = rootTurn.local;
  let middleGlobal = middleTurn.global;
  if (angle !== 0) {
    const roll = quaternionFromAxisAngle(upper.forward, angle);
    rootLocal = quaternionMultiply(rootLocal, roll);
    const rootGlobal = normalizedQuaternion(quaternionMultiply(parentPose, rootLocal));
    const middleLocal = quaternionMultiply(
      quaternionMultiply(quaternionInverse(roll), middleTurn.local),
      quaternionFromAxisAngle(lower.forward, angle)
    );
    middleGlobal = normalizedQuaternion(quaternionMultiply(rootGlobal, middleLocal));
  }
  // two_bone_ik_3d.cpp:831-834
  poses.setPoseRotation(root, rootLocal);
  poses.setPoseRotation(middle, localPoseRotation(poses, middle, middleGlobal));
}

// two_bone_ik_3d.cpp:757-770
export const readTwoBoneIK: PoseModifierReader = (node, world) => {
  const { active, influence, settings, mutableBoneAxes } = node.properties as TwoBoneIK3DProperties;
  if (!active) return null;
  return {
    influence,
    edit(poses) {
      const inverse = affineInverseTransform3D(world.skeletonGlobal);
      for (const setting of settings) {
        if (!setting.targetNode || !setting.poleNode) continue;
        const target = world.nodeGlobal(setting.targetNode);
        const pole = world.nodeGlobal(setting.poleNode);
        if (!target || !pole) continue;
        solve(
          poses,
          setting,
          mutableBoneAxes,
          transform3DXform(inverse, target.origin),
          transform3DXform(inverse, pole.origin)
        );
      }
    },
  };
};

readTwoBoneIK.nodeTargets = (node) => {
  const { active, settings } = node.properties as TwoBoneIK3DProperties;
  return active ? settings.flatMap((s) => [s.targetNode, s.poleNode]).filter(Boolean) : [];
};
