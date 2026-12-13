import { basisGetRotationQuaternion, basisOrthonormalized } from '../../../../godot/math/basis.js';
import { clamp, isZeroApprox } from '../../../../godot/math/math.js';
import { QUATERNION_IDENTITY } from '../../../../godot/math/quaternion.js';
import { storedReal as f, storedVector3 } from '../../../../godot/math/real.js';
import { hasSignBit, isEqualApproxf, isZeroApproxf } from '../../../../godot/math/realMath.js';
import {
  basisOfTransform3D,
  multiplyTransform3D,
  rotatedLocal,
  transform3DXform,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import {
  vector3IsEqualApprox,
  vector3Sub,
  vector3Unit,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { axisFromBoneAxis, OriginFrom } from '../../../../godot/scene/skeletonModifier.js';
import type { ModifierWorld, PoseModifierReader } from '../../skeleton3d/poseModifier.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { boneOf } from '../shared/boneOf.js';
import {
  axisVector,
  basisXformInverse,
  projectedAngle,
  secondaryRotationAxis,
} from '../shared/rotationAxes.js';
import type { AxisLimits, LookAtModifier3DProperties } from './types.js';

// look_at_modifier_3d.cpp:697-714
function splineY(start: number, endX: number, x: number): number {
  const a = start - 2 + endX;
  const b = 2 - 2 * start;
  const c = start - x;
  let t;
  if (isZeroApprox(a)) t = -c / b;
  else {
    const root = Math.sqrt(b * b - 4 * a * c);
    t = (-b + root) / (2 * a);
    if (!(0 <= t && t <= 1)) t = (-b - root) / (2 * a);
  }
  const u = 1 - t;
  return u * u * start + 2 * u * t + t * t;
}

// look_at_modifier_3d.cpp:671-695
function damp(angle: number, limit: number, threshold: number): number {
  const value = Math.abs(angle);
  const sign = hasSignBit(angle) ? -1 : 1;
  if (isEqualApproxf(threshold, 1) || isZeroApproxf(limit) || f(value / limit) <= threshold) {
    return sign * clamp(value, 0, limit);
  }
  return sign * f(limit * f(splineY(threshold, f(Math.PI / limit), value / limit)));
}

function limited(angle: number, limits: AxisLimits, props: LookAtModifier3DProperties): number {
  if (!props.useAngleLimitation) return angle;
  if (props.symmetryLimitation) return damp(angle, limits.limitAngle / 2, limits.dampThreshold);
  return hasSignBit(angle)
    ? damp(angle, limits.negativeLimitAngle, limits.negativeDampThreshold)
    : damp(angle, limits.positiveLimitAngle, limits.positiveDampThreshold);
}

// look_at_modifier_3d.cpp:716-782
function lookAtWithAxes(rest: Transform3D, forward: Vector3, props: LookAtModifier3DProperties): Transform3D {
  const { forwardAxis, primaryRotationAxis: axis } = props;
  const primary = projectedAngle(basisOfTransform3D(rest), forwardAxis, forward, axis);
  const result = rotatedLocal(rest, axisVector(axis), limited(primary, props.primary, props));
  if (!props.useSecondaryRotation) return result;
  // Measure the second angle after the full primary turn, even when a limit clips the first.
  const full = props.useAngleLimitation ? rotatedLocal(rest, axisVector(axis), primary) : result;
  const secondary = secondaryRotationAxis(forwardAxis, axis);
  const angle = projectedAngle(basisOfTransform3D(full), forwardAxis, forward, secondary);
  return rotatedLocal(result, axisVector(secondary), limited(angle, props.secondary, props));
}

// The external origin is optional and only read once the target resolves.
function targetsOf(props: LookAtModifier3DProperties): string[] {
  if (!props.active || !props.targetNode) return [];
  return props.originFrom === OriginFrom.EXTERNAL_NODE && props.originExternalNode
    ? [props.targetNode, props.originExternalNode]
    : [props.targetNode];
}

// look_at_modifier_3d.cpp:541-554
function originTransform(
  props: LookAtModifier3DProperties,
  poses: BonePoses,
  world: ModifierWorld,
  space: Transform3D,
  external: string | undefined
): Transform3D {
  if (props.originFrom === OriginFrom.SPECIFIC_BONE) {
    const index = boneOf(poses, props.originBoneName, props.originBone);
    if (index >= 0) return multiplyTransform3D(world.skeletonGlobal, poses.globalPose(index));
  } else if (external) {
    return world.nodeGlobal(external) ?? space;
  }
  return space;
}

// look_at_modifier_3d.cpp:569-574,610-621. The first previous direction is positive zero.
// Any nonzero direction starts a transition. At coincidence both distances are zero,
// but a rotated rest can still put a negative zero on one of the checked axes.
function startsTransition(local: Vector3, props: LookAtModifier3DProperties): boolean {
  if (isZeroApproxf(props.duration)) return false;
  if (local.x !== 0 || local.y !== 0 || local.z !== 0) return true;
  if (props.originSafeMargin < 0) return false;
  const components = [local.x, local.y, local.z];
  const { forwardAxis, primaryRotationAxis } = props;
  return (
    hasSignBit(components[axisFromBoneAxis(forwardAxis)]!) ||
    hasSignBit(components[primaryRotationAxis]!) ||
    hasSignBit(components[secondaryRotationAxis(forwardAxis, primaryRotationAxis)]!)
  );
}

// look_at_modifier_3d.cpp:515-608,784-790
function editPose(props: LookAtModifier3DProperties, poses: BonePoses, world: ModifierWorld) {
  const bone = boneOf(poses, props.boneName, props.bone);
  if (bone < 0) return;
  const rest = props.relative ? poses.pose(bone) : poses.rest(bone);
  const parent = poses.parentOf(bone);
  const base =
    parent < 0 ? world.skeletonGlobal : multiplyTransform3D(world.skeletonGlobal, poses.globalPose(parent));
  const space = { ...base, origin: transform3DXform(base, rest.origin) };
  let destination = poses.poseRotation(bone);
  let transition = props.transitionStarted;
  const [path, external] = targetsOf(props);
  const target = path && world.nodeGlobal(path);
  if (target) {
    const origin = transform3DXform(
      originTransform(props, poses, world, space, external),
      props.originOffset
    );
    const delta = vector3Sub(storedVector3(target.origin), origin);
    const forward = vector3Unit(basisXformInverse(basisOrthonormalized(basisOfTransform3D(space)), delta));
    const abs = { x: Math.abs(forward.x), y: Math.abs(forward.y), z: Math.abs(forward.z) };
    if (!vector3IsEqualApprox(abs, axisVector(props.primaryRotationAxis))) {
      const local = basisXformInverse(basisOfTransform3D(rest), forward);
      transition ||= startsTransition(local, props);
      destination = basisGetRotationQuaternion(basisOfTransform3D(lookAtWithAxes(rest, forward, props)));
    }
  }
  poses.setPoseRotation(bone, transition ? QUATERNION_IDENTITY : destination);
}

export const readLookAtModifier: PoseModifierReader = (node, world) => {
  const props = node.properties as LookAtModifier3DProperties;
  if (!props.active) return null;
  return { influence: props.influence, edit: (poses) => editPose(props, poses, world) };
};

readLookAtModifier.nodeTargets = (node) => targetsOf(node.properties as LookAtModifier3DProperties);
