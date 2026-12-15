import {
  IDENTITY_BASIS,
  basisGetRotationQuaternion,
  basisOrthonormalized,
  basisXformInvVector,
} from '../../../../godot/math/basis.js';
import { TAU, clamp, isZeroApprox } from '../../../../godot/math/math.js';
import {
  QUATERNION_IDENTITY,
  interpolateViaRest,
  quaternionSlerp,
  type Quaternion,
} from '../../../../godot/math/quaternion.js';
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
  VECTOR3_ZERO,
  vector2Length,
  vector3DotOf,
  vector3IsEqualApprox,
  vector3Sub,
  vector3Unit,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { runEquation } from '../../../../godot/scene/easingEquations.js';
import { axisFromBoneAxis, OriginFrom } from '../../../../godot/scene/skeletonModifier.js';
import type { ModifierWorld, PoseModifierReader } from '../../skeleton3d/poseModifier.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { boneOf } from '../shared/boneOf.js';
import {
  axisVector,
  basisVectorFromBoneAxis,
  projectedAngle,
  projectionVector,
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

interface Transition {
  forward: Vector3;
  previous: Quaternion;
  from: Quaternion;
  remaining: number;
}

function isZero({ x, y, z }: Vector3): boolean {
  return x === 0 && y === 0 && z === 0;
}

// look_at_modifier_3d.cpp:565-590,610-622
function flipped(previous: Vector3, current: Vector3, props: LookAtModifier3DProperties): boolean {
  if (isZero(previous) !== isZero(current)) return true;
  const { forwardAxis, primaryRotationAxis: primary, originSafeMargin: margin, influence } = props;
  const forward = axisFromBoneAxis(forwardAxis);
  const secondary = secondaryRotationAxis(forwardAxis, primary);
  const before = [previous.x, previous.y, previous.z];
  const after = [current.x, current.y, current.z];
  const crossed = (axis: number) => hasSignBit(before[axis]!) !== hasSignBit(after[axis]!);
  function intersects(axis: number, check: number, plane = false): boolean {
    if (!crossed(axis)) return false;
    return plane
      ? !(
          vector2Length(projectionVector(previous, check)) > margin &&
          vector2Length(projectionVector(current, check)) > margin
        )
      : !(Math.abs(before[check]!) > margin && Math.abs(after[check]!) > margin);
  }
  if (intersects(forward, secondary) || intersects(primary, primary, true) || intersects(secondary, forward))
    return true;
  if (!(props.useAngleLimitation || influence < 1) || !crossed(secondary)) return false;
  const limits = props.primary;
  const range = props.symmetryLimitation
    ? limits.limitAngle
    : f(limits.positiveLimitAngle + limits.negativeLimitAngle);
  const direction = basisVectorFromBoneAxis(IDENTITY_BASIS, forwardAxis);
  return (
    (influence < 1 || !isEqualApproxf(range, f(TAU))) &&
    vector3DotOf(previous, direction) < 0 &&
    vector3DotOf(current, direction) < 0
  );
}

// look_at_modifier_3d.cpp:522-563
function destinationOf(
  props: LookAtModifier3DProperties,
  poses: BonePoses,
  world: ModifierWorld,
  bone: number,
  rest: Transform3D,
  state?: Transition
): Quaternion {
  const parent = poses.parentOf(bone);
  const base =
    parent < 0 ? world.skeletonGlobal : multiplyTransform3D(world.skeletonGlobal, poses.globalPose(parent));
  const space = { ...base, origin: transform3DXform(base, rest.origin) };
  let destination = poses.poseRotation(bone);
  const [path, external] = targetsOf(props);
  const target = path && world.nodeGlobal(path);
  if (target) {
    const origin = transform3DXform(
      originTransform(props, poses, world, space, external),
      props.originOffset
    );
    const delta = vector3Sub(storedVector3(target.origin), origin);
    const forward = vector3Unit(basisXformInvVector(basisOrthonormalized(basisOfTransform3D(space)), delta));
    const abs = { x: Math.abs(forward.x), y: Math.abs(forward.y), z: Math.abs(forward.z) };
    if (vector3IsEqualApprox(abs, axisVector(props.primaryRotationAxis))) {
      if (state) state.forward = VECTOR3_ZERO;
    } else {
      if (state) state.forward = basisXformInvVector(basisOfTransform3D(rest), forward);
      destination = basisGetRotationQuaternion(basisOfTransform3D(lookAtWithAxes(rest, forward, props)));
    }
  }
  return destination;
}

// look_at_modifier_3d.cpp:515-520,593-608,784-790
function editPose(
  props: LookAtModifier3DProperties,
  poses: BonePoses,
  world: ModifierWorld,
  state?: Transition,
  delta = 0
) {
  const bone = boneOf(poses, props.boneName, props.bone);
  if (bone < 0) return false;
  const rest = props.relative ? poses.pose(bone) : poses.rest(bone);
  const previous = state?.forward;
  let destination = destinationOf(props, poses, world, bone, rest, state);
  let needsFrame = false;
  if (state && previous) {
    if (flipped(previous, state.forward, props)) {
      state.from = state.previous;
      state.remaining = 1;
    }
    if (state.remaining > 0) {
      state.remaining = f(Math.max(0, state.remaining - f(1 / props.duration) * delta));
      const weight = runEquation(props.transitionType, props.easeType, f(1 - state.remaining), 0, 1, 1);
      // EXPO IN and OUT_IN finish below 1. Godot applies the exact target next frame.
      needsFrame = state.remaining > 0 || weight !== 1;
      if (props.useAngleLimitation || props.influence < 1) {
        const rotation = basisGetRotationQuaternion(basisOfTransform3D(rest));
        const start = interpolateViaRest(rotation, state.from, f(1 - weight), rotation);
        destination = interpolateViaRest(start, destination, weight, rotation);
      } else {
        destination = quaternionSlerp(state.from, destination, weight);
      }
    }
    state.previous = destination;
  }
  poses.setPoseRotation(bone, destination);
  return needsFrame;
}

export const readLookAtModifier: PoseModifierReader = (node, world) => {
  const props = node.properties as LookAtModifier3DProperties;
  if (!props.active) return null;
  const start = () => ({
    forward: VECTOR3_ZERO,
    previous: QUATERNION_IDENTITY,
    from: QUATERNION_IDENTITY,
    remaining: props.transitionStarted ? 1 : 0,
  });
  const timed = !isZeroApproxf(props.duration);
  return {
    influence: props.influence,
    edit: (poses) => editPose(props, poses, world, timed ? start() : undefined),
    world,
    play: timed
      ? () => {
          const state = start();
          return (poses, delta, current = world) => editPose(props, poses, current, state, delta);
        }
      : undefined,
  };
};

readLookAtModifier.nodeTargets = (node) => targetsOf(node.properties as LookAtModifier3DProperties);
