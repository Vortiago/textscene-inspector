import { IDENTITY_BASIS } from '../../../../godot/math/basis.js';
import { isZeroApprox } from '../../../../godot/math/math.js';
import {
  normalizedQuaternion,
  quaternionDot,
  quaternionInverse,
  quaternionIsNormalized,
  quaternionMultiply,
  type Quaternion,
} from '../../../../godot/math/quaternion.js';
import { storedReal as f } from '../../../../godot/math/real.js';
import { basisOfTransform3D, decomposeTransform3D } from '../../../../godot/math/transform3d.js';
import {
  VECTOR3_ZERO,
  vector3Add,
  vector3DotComponents,
  vector3IsEqualApprox,
  vector3Length,
  vector3NormalizeInto,
  vector3Scaled,
  vector3Sub,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { BoneDirection } from '../../../../godot/scene/skeletonModifier.js';
import { basisXformInvVector } from '../../../../godot/variant/operators/matrices.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { basisVectorFromBoneAxis } from './rotationAxes.js';

export function unit({ x, y, z }: Vector3): Vector3 {
  return vector3NormalizeInto({ x: 0, y: 0, z: 0 }, x, y, z);
}

export function dot(a: Vector3, b: Vector3): number {
  return vector3DotComponents(a.x, a.y, a.z, b.x, b.y, b.z);
}

// ik_modifier_3d.cpp:178-192
/** @canonical Local IK end axis from a bone direction or parent offset */
export function boneAxis(poses: BonePoses, bone: number, direction: number, mutable: boolean): Vector3 {
  if (direction !== BoneDirection.FROM_PARENT) return basisVectorFromBoneAxis(IDENTITY_BASIS, direction);
  const rest = poses.rest(bone);
  return unit(basisXformInvVector(basisOfTransform3D(rest), mutable ? poses.pose(bone).origin : rest.origin));
}

// ik_modifier_3d.cpp:170-176
/** @canonical Convert an IK joint rotation to its actual parent's frame */
export function localPoseRotation(poses: BonePoses, bone: number, global: Quaternion): Quaternion {
  const parent = poses.parentOf(bone);
  if (parent < 0) return global;
  return quaternionMultiply(
    quaternionInverse(decomposeTransform3D(poses.globalPose(parent)).rotation),
    global
  );
}

// skeleton_modifier_3d.cpp:307-328
/** @canonical Extract swing by removing twist about a bone axis */
export function swing(rotation: Quaternion, axis: Vector3): Quaternion {
  if (vector3IsEqualApprox(axis, VECTOR3_ZERO)) return rotation;
  const rot = quaternionIsNormalized(rotation) ? rotation : normalizedQuaternion(rotation);
  const normal = unit(axis);
  const twist = { ...vector3Scaled(normal, dot(rot, normal)), w: rot.w };
  if (isZeroApprox(quaternionDot(twist, twist))) return rot;
  const roll = quaternionIsNormalized(twist) ? twist : normalizedQuaternion(twist);
  return normalizedQuaternion(quaternionMultiply(rot, quaternionInverse(roll)));
}

// skeleton_modifier_3d.cpp:330-339
/** @canonical Snap a direction to the IK pole plane */
export function snapVectorToPlane(normal: Vector3, vector: Vector3): Vector3 {
  if (isZeroApprox(dot(normal, normal))) return vector;
  const n = unit(normal);
  const v = unit(vector);
  return vector3Scaled(
    vector3Sub(v, vector3Scaled(n, dot(n, v))),
    vector3Length(vector.x, vector.y, vector.z)
  );
}

// skeleton_modifier_3d.cpp:380-391
/** @canonical Unit normal from the IK chain line to a point */
export function projectedNormal(a: Vector3, b: Vector3, point: Vector3): Vector3 {
  const dir = vector3Sub(b, a);
  const denom = dot(dir, dir);
  if (isZeroApprox(denom)) return VECTOR3_ZERO;
  const t = f(dot(vector3Sub(point, a), dir) / denom);
  return unit(vector3Sub(point, vector3Add(a, vector3Scaled(dir, t))));
}
