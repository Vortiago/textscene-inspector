import { basisDiagonal, basisMultiply, basisOrthonormalized } from '../../../../godot/math/basis.js';
import { inverseLerp } from '../../../../godot/math/doubleMath.js';
import { clamp, CMP_EPSILON, lerp } from '../../../../godot/math/math.js';
import {
  QUATERNION_IDENTITY,
  quaternionFromAxisAngle,
  quaternionMultiply,
} from '../../../../godot/math/quaternion.js';
import { storedReal as f } from '../../../../godot/math/real.js';
import {
  basisOfTransform3D,
  decomposeTransform3D,
  interpolateTransform3D,
  transform3DFromQuaternionScale,
  transform3DOf,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { isEqualApproxf } from '../../../../godot/math/realMath.js';
import { VECTOR3_AXES } from '../../../../godot/math/vector.js';
import { ReferenceType } from '../../../../godot/scene/boneConstraint3d.js';
import { TransformMode } from '../../../../godot/scene/skeletonModifier.js';
import { constraintReader, referenceTransform } from '../boneconstraint3d/constraint.js';
import { rollAngle } from '../shared/rollAngle.js';
import { axisVector } from '../shared/rotationAxes.js';
import type { ConvertTransformSetting } from './types.js';

// convert_transform_modifier_3d.cpp:368-382
function referencePoint(transform: Transform3D, setting: ConvertTransformSetting): number {
  const axis = VECTOR3_AXES[setting.referenceAxis];
  if (!axis) return 0;
  switch (setting.referenceTransformMode) {
    case TransformMode.POSITION:
      return transform.origin[axis];
    case TransformMode.ROTATION:
      return rollAngle(decomposeTransform3D(transform).rotation, axisVector(setting.referenceAxis));
    case TransformMode.SCALE:
      return decomposeTransform3D(transform).scale[axis];
    default:
      return 0;
  }
}

// convert_transform_modifier_3d.cpp:385-390
function convert(point: number, setting: ConvertTransformSetting): number {
  const { referenceRangeMin: min, referenceRangeMax: max } = setting;
  const weight = isEqualApproxf(min, max) ? (point <= min ? 0 : 1) : inverseLerp(min, max, point);
  return lerp(setting.applyRangeMin, setting.applyRangeMax, clamp(weight, 0, 1));
}

// convert_transform_modifier_3d.cpp:391-446
export const readConvertTransformModifier = constraintReader<ConvertTransformSetting>(
  (poses, setting, bone, reference, influence) => {
    const axis = VECTOR3_AXES[setting.applyAxis];
    const relative = setting.relative && setting.referenceType !== ReferenceType.NODE;
    const source = referenceTransform(poses, bone, reference, relative);
    const point = convert(referencePoint(source, setting), setting);
    const pose = poses.pose(bone);
    const base = setting.additive ? pose : relative ? poses.rest(bone) : null;
    const blend = (target: Transform3D) => interpolateTransform3D(pose, target, setting.amount);
    switch (setting.applyTransformMode) {
      case TransformMode.POSITION: {
        if (!axis) return;
        const origin = { ...pose.origin, [axis]: f((base?.origin[axis] ?? 0) + point) };
        poses.setPosePosition(bone, blend({ ...pose, origin }).origin);
        break;
      }
      case TransformMode.ROTATION: {
        const limit = Math.PI - CMP_EPSILON;
        const angle = influence < 1 || setting.amount < 1 ? clamp(point, -limit, limit) : point;
        // quaternion.cpp:283-286
        const turn = axis
          ? quaternionFromAxisAngle(axisVector(setting.applyAxis), f(angle))
          : QUATERNION_IDENTITY;
        const rotation = base ? quaternionMultiply(decomposeTransform3D(base).rotation, turn) : turn;
        const target = transform3DFromQuaternionScale(
          rotation,
          decomposeTransform3D(pose).scale,
          pose.origin
        );
        poses.setPoseRotation(bone, decomposeTransform3D(blend(target)).rotation);
        break;
      }
      case TransformMode.SCALE: {
        if (!axis) return;
        const { scale } = decomposeTransform3D(base ?? pose);
        scale[axis] = f(base ? scale[axis] * point : point);
        const basis = basisOrthonormalized(basisOfTransform3D(pose));
        const target = transform3DOf(
          basisMultiply(basis, basisDiagonal(scale.x, scale.y, scale.z)),
          pose.origin
        );
        poses.setPoseScale(bone, decomposeTransform3D(blend(target)).scale);
        break;
      }
    }
  }
);
