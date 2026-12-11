import {
  normalizedQuaternion,
  QUATERNION_IDENTITY,
  quaternionFromAxisAngle,
  quaternionInverse,
  quaternionMultiply,
  type Quaternion,
} from '../../../../godot/math/quaternion.js';
import {
  decomposeTransform3D,
  interpolateTransform3D,
  transform3DFromQuaternionScale,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { storedReal as f } from '../../../../godot/math/real.js';
import { VECTOR3_AXES, vector3Add, vector3Mul, type Vector3 } from '../../../../godot/math/vector.js';
import { ReferenceType } from '../../../../godot/scene/skeletonModifier.js';
import { constraintReader, referenceTransform } from '../boneconstraint3d/constraint.js';
import { axisVector } from '../shared/rotationAxes.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { rollAngle } from '../shared/rollAngle.js';
import type { CopyTransformSetting } from './types.js';

/** `CopyTransformModifier3D::TransformFlag` (`copy_transform_modifier_3d.h:40-42`). */
const COPY_POSITION = 1;
const COPY_ROTATION = 2;
const COPY_SCALE = 4;

/** `CopyTransformModifier3D::AxisFlag` (`copy_transform_modifier_3d.h:47-49`). */
const AXIS_X = 1;
const AXIS_Y = 2;
const AXIS_Z = 4;

export const readCopyTransformModifier = constraintReader<CopyTransformSetting>(
  (poses, setting, bone, reference) => {
    copyOnto(poses, setting, bone, referenceTransform(poses, bone, reference, setting.relative));
  }
);

/** `_process_copy` (`:398-488`): mask, invert, place and blend `reference`, then write the flagged parts. */
function copyOnto(
  poses: BonePoses,
  setting: CopyTransformSetting,
  applyBone: number,
  reference: Transform3D
): void {
  const decomposed = decomposeTransform3D(reference);
  const position = { ...reference.origin };
  const scale = { ...decomposed.scale };
  for (let i = 0; i < 3; i++) {
    const axis = VECTOR3_AXES[i]!;
    if (!(setting.axisFlags & (1 << i))) {
      position[axis] = 0;
      scale[axis] = 1;
    }
  }
  let rotation = maskedRotation(decomposed.rotation, setting.axisFlags);
  for (let i = 0; i < 3; i++) {
    const axis = VECTOR3_AXES[i]!;
    if (setting.axisFlags & setting.invertFlags & (1 << i)) {
      position[axis] = f(position[axis] * -1);
      rotation = { ...rotation, [axis]: f(rotation[axis] * -1) };
      scale[axis] = f(1 / scale[axis]);
    }
  }
  rotation = normalizedQuaternion(rotation);

  const placed = placedOnApplyBone(poses, setting, applyBone, { position, rotation, scale });
  const blended = interpolateTransform3D(poses.pose(applyBone), placed, setting.amount);
  const { rotation: blendedRotation, scale: blendedScale } = decomposeTransform3D(blended);
  if (setting.copyFlags & COPY_POSITION) poses.setPosePosition(applyBone, blended.origin);
  if (setting.copyFlags & COPY_ROTATION) poses.setPoseRotation(applyBone, blendedRotation);
  if (setting.copyFlags & COPY_SCALE) poses.setPoseScale(applyBone, blendedScale);
}

/** The rotation kept by the enabled axes (`copy_transform_modifier_3d.cpp:411-451`). */
function maskedRotation(rotation: Quaternion, axisFlags: number): Quaternion {
  switch (axisFlags) {
    case 0:
      return QUATERNION_IDENTITY;
    case AXIS_X:
    case AXIS_Y:
    case AXIS_Z: {
      const axis = axisVector(Math.log2(axisFlags));
      return quaternionFromAxisAngle(axis, rollAngle(rotation, axis));
    }
    case AXIS_X | AXIS_Y:
      return withoutRoll(rotation, axisVector(2));
    case AXIS_Y | AXIS_Z:
      return withoutRoll(rotation, axisVector(0));
    case AXIS_Z | AXIS_X:
      return withoutRoll(rotation, axisVector(1));
    default:
      return rotation;
  }
}

/** `rotation * Quaternion(axis, roll).inverse()`: the turn with its roll about `axis` taken off. */
function withoutRoll(rotation: Quaternion, axis: Vector3): Quaternion {
  return quaternionMultiply(
    rotation,
    quaternionInverse(quaternionFromAxisAngle(axis, rollAngle(rotation, axis)))
  );
}

interface MaskedParts {
  position: Vector3;
  rotation: Quaternion;
  scale: Vector3;
}

/** The masked parts placed over the pose, the rest or nothing of the apply bone (`:476-488`). */
function placedOnApplyBone(
  poses: BonePoses,
  setting: CopyTransformSetting,
  applyBone: number,
  { position, rotation, scale }: MaskedParts
): Transform3D {
  // A reference node is never relative (`is_relative`, `copy_transform_modifier_3d.h:61-66`).
  const isRelative = setting.relative && setting.referenceType !== ReferenceType.NODE;
  const base = setting.additive
    ? {
        position: poses.posePosition(applyBone),
        rotation: poses.poseRotation(applyBone),
        scale: poses.poseScale(applyBone),
      }
    : isRelative
      ? restPartsOf(poses.rest(applyBone))
      : undefined;
  if (!base) return transform3DFromQuaternionScale(rotation, scale, position);
  return transform3DFromQuaternionScale(
    quaternionMultiply(base.rotation, rotation),
    vector3Mul(base.scale, scale),
    vector3Add(base.position, position)
  );
}

function restPartsOf(rest: Transform3D): MaskedParts {
  return { position: rest.origin, ...decomposeTransform3D(rest) };
}
