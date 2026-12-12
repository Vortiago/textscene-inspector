import { IDENTITY_BASIS } from '../../../../godot/math/basis.js';
import { acosClamped, isZeroApprox } from '../../../../godot/math/math.js';
import { quaternionFromAxisAngle, type Quaternion } from '../../../../godot/math/quaternion.js';
import { storedReal as f } from '../../../../godot/math/real.js';
import {
  VECTOR3_ZERO,
  vector3Add,
  vector3CrossInto,
  vector3IsEqualApprox,
  vector3Length,
  vector3Scaled,
  vector3Sub,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { SecondaryDirection } from '../../../../godot/scene/skeletonModifier.js';
import { quaternionXform } from '../../../../godot/variant/operators/matrices.js';
import { dot, projectedNormal, snapVectorToPlane, unit } from '../shared/ik.js';
import { basisVectorFromBoneAxis } from '../shared/rotationAxes.js';
import type { TwoBoneSetting } from './types.js';

interface Chain {
  root: Vector3;
  middle: Vector3;
  end: Vector3;
  pole: Vector3;
}

function distanceSquared(a: Vector3, b: Vector3): number {
  const delta = vector3Sub(a, b);
  return dot(delta, delta);
}

// two_bone_ik_3d.cpp:772-825
export function solveChain(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  upper: number,
  lower: number
): Chain | null {
  let delta = vector3Sub(target, root);
  if (vector3IsEqualApprox(delta, VECTOR3_ZERO)) return null;
  const squared = dot(delta, delta);
  const reach = f(upper + lower);
  if (squared >= reach * reach) {
    const direction = unit(delta);
    const middle = vector3Add(root, vector3Scaled(direction, upper));
    return { root, middle, end: vector3Add(middle, vector3Scaled(direction, lower)), pole };
  }
  const minimum = Math.abs(f(upper - lower));
  let end = target;
  if (squared < minimum * minimum) {
    end = vector3Add(root, vector3Scaled(unit(delta), minimum));
    delta = vector3Sub(end, root);
  }

  const distance = vector3Length(delta.x, delta.y, delta.z);
  const along = (distance * distance + upper * upper - lower * lower) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  const center = vector3Add(root, vector3Scaled(unit(delta), f(along)));
  const offset = vector3Scaled(projectedNormal(root, end, pole), f(height));
  const plus = vector3Add(center, offset);
  const minus = vector3Sub(center, offset);
  const middle = distanceSquared(plus, pole) < distanceSquared(minus, pole) ? plus : minus;
  return { root, middle, end, pole };
}

function cross(a: Vector3, b: Vector3): Vector3 {
  return vector3CrossInto({ x: 0, y: 0, z: 0 }, a, b);
}

// two_bone_ik_3d.h:78-108,181-218
export function poleRoll(
  setting: TwoBoneSetting,
  { root, middle, end, pole }: Chain,
  middlePose: Quaternion
): number {
  const { poleDirection, poleDirectionVector } = setting;
  if (poleDirection === SecondaryDirection.NONE) return 0;
  const local =
    poleDirection === SecondaryDirection.CUSTOM
      ? poleDirectionVector
      : basisVectorFromBoneAxis(IDENTITY_BASIS, poleDirection - SecondaryDirection.PLUS_X);
  if (vector3IsEqualApprox(local, VECTOR3_ZERO)) return 0;
  const direction = projectedNormal(root, end, pole);
  const axis = unit(unit(vector3Sub(end, middle)));
  const k = unit(quaternionXform(middlePose, local));
  const normal = unit(cross(direction, unit(vector3Sub(middle, root))));
  if (vector3IsEqualApprox(axis, VECTOR3_ZERO) || isZeroApprox(dot(normal, k))) return 0;

  // Solve c0 cos(t) + c1 sin(t) + c2 = 0 and take the rotation facing the pole.
  const projection = dot(k, axis);
  const c0 = dot(normal, vector3Sub(k, vector3Scaled(axis, projection)));
  const c1 = dot(normal, cross(axis, k));
  const c2 = f(dot(normal, axis) * projection);
  const radius = Math.sqrt(c0 * c0 + c1 * c1);
  if (!radius) return 0;
  const phi = Math.atan2(c1, c0);
  const angle = acosClamped(-c2 / radius);
  const poleProjection = unit(snapVectorToPlane(normal, direction));
  function score(t: number) {
    if (vector3IsEqualApprox(poleProjection, VECTOR3_ZERO)) return Math.abs(t);
    const candidate = quaternionXform(quaternionFromAxisAngle(axis, t), k);
    return dot(unit(snapVectorToPlane(normal, candidate)), poleProjection);
  }
  return score(phi + angle) >= score(phi - angle) ? phi + angle : phi - angle;
}
