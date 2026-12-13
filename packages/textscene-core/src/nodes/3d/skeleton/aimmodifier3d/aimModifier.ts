import {
  quaternionMultiply,
  quaternionSlerp,
  quaternionXformInverse,
} from '../../../../godot/math/quaternion.js';
import {
  basisOfTransform3D,
  decomposeTransform3D,
  identityTransform3D,
  rotatedLocal,
  transform3DXform,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { quaternionArc } from '../../../../godot/variant/construct/rotations.js';
import {
  VECTOR3_ZERO,
  vector3IsEqualApprox,
  vector3Unit,
  vector3Sub,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { constraintReader } from '../boneconstraint3d/constraint.js';
import {
  axisVector,
  basisVectorFromBoneAxis,
  projectedAngle,
  secondaryRotationAxis,
} from '../shared/rotationAxes.js';
import type { AimSetting } from './types.js';

function turn(source: Transform3D, forward: number, target: Vector3, axis: number): Transform3D {
  return rotatedLocal(
    source,
    axisVector(axis),
    projectedAngle(basisOfTransform3D(source), forward, target, axis)
  );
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
  if (vector3IsEqualApprox(local, VECTOR3_ZERO)) return;
  const forward = vector3Unit(local);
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
      quaternionArc(vector3Unit(basisVectorFromBoneAxis(basisOfTransform3D(source), forwardAxis)), forward),
      decomposeTransform3D(source).rotation
    );
  }
  poses.setPoseRotation(bone, quaternionSlerp(poses.poseRotation(bone), destination, setting.amount));
});
