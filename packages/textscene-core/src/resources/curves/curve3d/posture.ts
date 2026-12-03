import { setVector3At, vector3At } from '../../shapes/packedElements';
import {
  basisFromColumns,
  basisFromQuaternion,
  basisGetQuaternion,
  basisMultiply,
  basisOrthonormalized,
  IDENTITY_BASIS,
  type BasisComponents,
} from '../../../godot/math/basis.js';
import { basisSetAxisAngle, basisXform, basisScale } from '../../../godot/math/basisFloat.js';
import { acosClamped, lerpf, isZeroApprox, UNIT_EPSILON } from '../../../godot/math/math.js';
import { quaternionSlerp, normalizedQuaternion } from '../../../godot/math/quaternion.js';
import { realArcTrig } from '../../../godot/math/realArcTrig.js';
import { storedReal as f } from '../../../godot/math/real.js';
import {
  vector3EqualApprox,
  vector3Length,
  vector3CrossInto,
  vector3DotComponents,
  vector3NormalizeInto,
  vector3Scaled,
  type Vector3,
} from '../../../godot/math/vector.js';

export const UP = { x: 0, y: 1, z: 0 };
const RIGHT = { x: 1, y: 0, z: 0 };
export const ZERO = { x: 0, y: 0, z: 0 };

export function unit(v: Vector3): Vector3 {
  return vector3NormalizeInto({ ...ZERO }, v.x, v.y, v.z);
}

function cross(a: Vector3, b: Vector3): Vector3 {
  return vector3CrossInto({ ...ZERO }, a, b);
}

function dot(a: Vector3, b: Vector3): number {
  return vector3DotComponents(a.x, a.y, a.z, b.x, b.y, b.z);
}

/**
 * `Basis::looking_at` (basis.cpp:1033-1055), with the up vector and collinear fallback of the curve.
 * @canonical Build a Curve3D frame from a target and up vector
 */
export function lookingAt(target: Vector3, up = UP): BasisComponents {
  if (vector3EqualApprox(target, ZERO) || vector3EqualApprox(up, ZERO)) return IDENTITY_BASIS;
  const z = vector3Scaled(unit(target), -1);
  let x = cross(up, z);
  if (vector3EqualApprox(x, ZERO)) {
    const seed = Math.abs(up.x) <= Math.min(Math.abs(up.y), Math.abs(up.z)) ? RIGHT : UP;
    x = unit(cross(up, seed));
  }
  x = unit(x);
  return basisFromColumns(x, cross(z, x), z);
}

export function tangentOf(frame: BasisComponents): Vector3 {
  return { x: -frame[2], y: -frame[5], z: -frame[8] };
}

export function twistBasis(tangent: Vector3, tilt: number): BasisComponents {
  return basisSetAxisAngle([...IDENTITY_BASIS], tangent, tilt);
}

// curve.cpp:1795-1855
export function transportUp(
  positions: Float32Array,
  forwards: Float32Array,
  distances: Float32Array
): Float32Array {
  const ups = new Float32Array(forwards.length);
  const first = vector3At(forwards, 0);
  let frame = lookingAt(first, Math.abs(first.y) > 1 - UNIT_EPSILON ? RIGHT : UP);
  setVector3At(ups, 0, { x: frame[1], y: frame[4], z: frame[7] });
  for (let i = 1; i < distances.length; i++) {
    const previous = tangentOf(frame);
    const forward = vector3At(forwards, i);
    const axis = unit(cross(previous, forward));
    if (axis.x || axis.y || axis.z) {
      const angle = f(acosClamped(dot(previous, forward)));
      const rotation = basisSetAxisAngle([...IDENTITY_BASIS], axis, angle, realArcTrig(angle));
      frame = basisMultiply(rotation, frame);
    }
    frame = basisOrthonormalized(frame);
    setVector3At(ups, i, { x: frame[1], y: frame[4], z: frame[7] });
  }
  smoothLoop(positions, forwards, distances, ups);
  return ups;
}

// quaternion.h:138-169
function shortestArcAngle(start: Vector3, end: Vector3): number {
  const a = unit(start);
  const b = unit(end);
  const d = dot(a, b);
  if (Math.abs(d) > f(0.99999975)) return d >= 0 ? 0 : f(Math.PI);
  const s = f(Math.sqrt(f(f(1 + d) * 2)));
  const v = vector3Scaled(cross(a, b), f(1 / s));
  return f(2 * f(acosClamped(normalizedQuaternion({ ...v, w: f(s * 0.5) }).w)));
}

// Coincident ends can share a frame even on an open Curve3D (curve.cpp:1824-1855).
function smoothLoop(
  positions: Float32Array,
  forwards: Float32Array,
  distances: Float32Array,
  ups: Float32Array
): void {
  const last = distances.length - 1;
  if (!vector3EqualApprox(vector3At(positions, 0), vector3At(positions, last))) return;
  const firstForward = vector3At(forwards, 0);
  if (dot(firstForward, vector3At(forwards, last)) < 1 - UNIT_EPSILON) return;
  const firstUp = vector3At(ups, 0);
  const lastUp = vector3At(ups, last);
  const angle = shortestArcAngle(lastUp, firstUp);
  if (isZeroApprox(angle)) return;
  const sign = Math.sign(dot(cross(lastUp, firstUp), firstForward));
  for (let i = 1; i <= last; i++) {
    const axis = vector3Scaled(vector3At(forwards, i), sign);
    const rotation = twistBasis(axis, f(angle * f(distances[i]! / distances[last]!)));
    setVector3At(ups, i, basisXform(rotation, vector3At(ups, i)));
  }
}

// curve.cpp:1941-1969
export function samplePosture(from: BasisComponents, to: BasisComponents, fraction: number): BasisComponents {
  const q = quaternionSlerp(basisGetQuaternion(from), basisGetQuaternion(to), fraction);
  const rowScale = (row: 0 | 3 | 6) =>
    lerpf(
      vector3Length(from[row], from[row + 1]!, from[row + 2]!),
      vector3Length(to[row], to[row + 1]!, to[row + 2]!),
      fraction
    );
  return basisOrthonormalized(basisScale([...basisFromQuaternion(q)], rowScale(0), rowScale(3), rowScale(6)));
}
