/** Godot's `Quaternion` (`core/math/quaternion.h`) as plain components, and the operations a pose edit reads. */

// Float arithmetic: each `f(...)` rounds as a C++ `float` operation does.
import { CMP_EPSILON } from './math.js';
import { storedReal as f } from './real.js';
import {
  normalizedVector3,
  vector3Cross,
  vector3Dot,
  vector3Add,
  vector3Scaled,
  vector3CrossInto,
  type Vector3,
} from './vector.js';

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** The turn of no rotation. Callers treat a quaternion as immutable, so one value is shared. */
export const QUATERNION_IDENTITY: Quaternion = { x: 0, y: 0, z: 0, w: 1 };

/**
 * `Quaternion(axis, angle)` (`quaternion.cpp:283-302`): the vector part is the axis times
 * `sin(angle / 2)`, and a zero axis gives the all-zero quaternion.
 */
export function quaternionFromAxisAngle(axis: Vector3, angle: number): Quaternion {
  const length = f(Math.sqrt(f(f(f(axis.x * axis.x) + f(axis.y * axis.y)) + f(axis.z * axis.z))));
  if (length === 0) return { x: 0, y: 0, z: 0, w: 0 };
  const halfAngle = f(angle * 0.5);
  const s = f(f(Math.sin(halfAngle)) / length);
  return { x: f(axis.x * s), y: f(axis.y * s), z: f(axis.z * s), w: f(Math.cos(halfAngle)) };
}

/**
 * `Quaternion::operator*` (`quaternion.h:196-203`): `left * right` turns by `right` first.
 *
 * @canonical A Quaternion product, inverse, normal form, slerp and axis-angle, in float32
 *   `quaternionMultiply`, `quaternionInverse`, `normalizedQuaternion`, `quaternionSlerp` and
 *   `quaternionFromAxisAngle`.
 */
export function quaternionMultiply(left: Quaternion, right: Quaternion): Quaternion {
  const { x: lx, y: ly, z: lz, w: lw } = left;
  const { x: rx, y: ry, z: rz, w: rw } = right;
  return {
    x: f(f(f(lw * rx) + f(lx * rw)) + f(f(ly * rz) - f(lz * ry))),
    y: f(f(f(lw * ry) + f(ly * rw)) + f(f(lz * rx) - f(lx * rz))),
    z: f(f(f(lw * rz) + f(lz * rw)) + f(f(lx * ry) - f(ly * rx))),
    w: f(f(f(lw * rw) - f(lx * rx)) - f(f(ly * ry) + f(lz * rz))),
  };
}

/** `Quaternion::inverse` (`quaternion.h:74-80`): the conjugate, which inverts a unit quaternion. */
export function quaternionInverse({ x, y, z, w }: Quaternion): Quaternion {
  return { x: f(-x), y: f(-y), z: f(-z), w };
}

// quaternion.cpp:61-70, quaternion.h:173-178
/** @canonical The float32 length of a Quaternion */
export function quaternionLength(q: Quaternion): number {
  return f(Math.sqrt(quaternionDot(q, q)));
}

// quaternion.cpp:65-71, quaternion.h:202-204
export function normalizedQuaternion(q: Quaternion, length = quaternionLength(q)): Quaternion {
  const inverse = f(1 / length);
  return { ...vector3Scaled(q, inverse), w: f(q.w * inverse) };
}

/**
 * `Quaternion::slerp` (`quaternion.cpp:101-140`): along the shorter arc, by `weight`. Two
 * quaternions within `CMP_EPSILON` of coinciding interpolate linearly.
 */
export function quaternionSlerp(from: Quaternion, to: Quaternion, weight: number): Quaternion {
  let cosine = quaternionDot(from, to);
  const sign = cosine < 0 ? -1 : 1;
  cosine = Math.abs(cosine);
  let fromScale = f(1 - weight);
  let toScale = weight;
  if (f(1 - cosine) > CMP_EPSILON) {
    const omega = f(Math.acos(cosine));
    const sine = f(Math.sin(omega));
    fromScale = f(Math.sin((1 - weight) * omega) / sine);
    toScale = f(Math.sin(weight * omega) / sine);
  }
  return {
    x: f(f(fromScale * from.x) + f(toScale * sign * to.x)),
    y: f(f(fromScale * from.y) + f(toScale * sign * to.y)),
    z: f(f(fromScale * from.z) + f(toScale * sign * to.z)),
    w: f(f(fromScale * from.w) + f(toScale * sign * to.w)),
  };
}

/** `Quaternion::dot` (`quaternion.h`). */
export function quaternionDot(a: Quaternion, b: Quaternion): number {
  const xy = f(f(a.x * b.x) + f(a.y * b.y));
  return f(f(xy + f(a.z * b.z)) + f(a.w * b.w));
}

// quaternion.h:138-166
/** @canonical The shortest rotation between two vectors as a Quaternion */
export function shortestArc(from: Vector3, to: Vector3): Quaternion {
  const a = normalizedVector3(from.x, from.y, from.z);
  const b = normalizedVector3(to.x, to.y, to.z);
  const dot = vector3Dot(a, b);
  if (Math.abs(dot) > f(0.99999975)) {
    if (dot >= 0) return QUATERNION_IDENTITY;
    // vector3.h:375-382
    const ax = Math.abs(a[0]);
    const [x, y, z] = normalizedVector3(
      ...vector3Cross(a, ax <= Math.abs(a[1]) && ax <= Math.abs(a[2]) ? [1, 0, 0] : [0, 1, 0])
    );
    return normalizedQuaternion({ x, y, z, w: 0 });
  }
  const [x, y, z] = vector3Cross(a, b);
  const s = f(Math.sqrt(f(1 + dot) * 2));
  return normalizedQuaternion({ ...vector3Scaled({ x, y, z }, f(1 / s)), w: f(s / 2) });
}

// quaternion.h:92-102
/** @canonical Rotate a Vector3 by the inverse of a unit Quaternion */
export function quaternionXformInverse(rotation: Quaternion, point: Vector3): Vector3 {
  const inverse = quaternionInverse(rotation);
  const uv = vector3CrossInto({ x: 0, y: 0, z: 0 }, inverse, point);
  const uuv = vector3CrossInto({ x: 0, y: 0, z: 0 }, inverse, uv);
  return vector3Add(point, vector3Scaled(vector3Add(vector3Scaled(uv, inverse.w), uuv), 2));
}
