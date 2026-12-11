import { basisColumn } from '../../../../godot/math/basis.js';
import {
  quaternionMultiply,
  quaternionSlerp,
  quaternionXformInverse,
  shortestArc,
} from '../../../../godot/math/quaternion.js';
import {
  basisOfTransform3D,
  decomposeTransform3D,
  identityTransform3D,
  rotatedLocal,
  transform3DXform,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import {
  normalizedVector2,
  vector3EqualApprox,
  VECTOR3_ZERO,
  vector2AngleTo,
  vector3Dot,
  vector3NormalizeInto,
  vector3Sub,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { constraintReader } from '../boneconstraint3d/constraint.js';
import {
  axisVector,
  basisVectorFromBoneAxis,
  projectionVector,
  secondaryRotationAxis,
} from '../shared/rotationAxes.js';
import type { AimSetting } from './types.js';

function direction({ x, y, z }: Vector3): Vector3 {
  return vector3NormalizeInto({ x: 0, y: 0, z: 0 }, x, y, z);
}

function currentVector(source: Transform3D, forward: number): Vector3 {
  return direction(basisVectorFromBoneAxis(basisOfTransform3D(source), forward));
}

// aim_modifier_3d.cpp:233-248
function turn(source: Transform3D, forward: number, target: Vector3, axis: number): Transform3D {
  const basis = basisOfTransform3D(source);
  const projected = ({ x, y, z }: Vector3) => {
    // Basis::xform_inv uses the transpose even with nonuniform scale.
    const dot = (column: number) => vector3Dot(basisColumn(basis, column), [x, y, z]);
    return normalizedVector2(projectionVector({ x: dot(0), y: dot(1), z: dot(2) }, axis));
  };
  const angle = vector2AngleTo(projected(target), projected(currentVector(source, forward)));
  return rotatedLocal(source, axisVector(axis), angle);
}

// aim_modifier_3d.cpp:193-255
export const readAimModifier = constraintReader<AimSetting>((poses, setting, bone, reference) => {
  if (bone === reference) return;
  const target =
    typeof reference === 'number'
      ? poses.globalPose(reference).origin
      : quaternionXformInverse(
          decomposeTransform3D(reference.skeleton).rotation,
          vector3Sub(reference.node.origin, reference.skeleton.origin)
        );
  const source = setting.relative ? poses.pose(bone) : poses.rest(bone);
  const parent = poses.parentOf(bone);
  const space = parent < 0 ? identityTransform3D() : poses.globalPose(parent);
  const delta = vector3Sub(target, transform3DXform(space, source.origin));
  const local = quaternionXformInverse(decomposeTransform3D(space).rotation, delta);
  if (vector3EqualApprox(local, VECTOR3_ZERO)) return;
  const forward = direction(local);
  const { forwardAxis, primaryRotationAxis } = setting;
  let destination;
  if (setting.useEuler) {
    const primary = turn(source, forwardAxis, forward, primaryRotationAxis);
    const result = setting.useSecondaryRotation
      ? turn(primary, forwardAxis, forward, secondaryRotationAxis(forwardAxis, primaryRotationAxis))
      : primary;
    destination = decomposeTransform3D(result).rotation;
  } else {
    destination = quaternionMultiply(
      shortestArc(currentVector(source, forwardAxis), forward),
      decomposeTransform3D(source).rotation
    );
  }
  poses.setPoseRotation(bone, quaternionSlerp(poses.poseRotation(bone), destination, setting.amount));
});
