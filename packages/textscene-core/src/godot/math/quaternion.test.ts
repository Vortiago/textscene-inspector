import { describe, expect, it } from 'vitest';
import { quaternionArc } from '../variant/construct/rotations.js';
import {
  interpolateViaRest,
  normalizedQuaternion,
  quaternionAngleTo,
  QUATERNION_IDENTITY,
  quaternionFromAxisAngle,
  quaternionInverse,
  quaternionLength,
  quaternionMultiply,
  quaternionSlerp,
  quaternionXformInverse,
  type Quaternion,
} from './quaternion.js';

// Expected values are what Godot 4.6.3 prints for the same call (`var_to_str`).
const TURN_ABOUT_Z: Quaternion = quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, 0.5);
const TURN_ABOUT_X: Quaternion = quaternionFromAxisAngle({ x: 1, y: 0, z: 0 }, 1.9);

function bitsOf(q: Quaternion): string {
  return Buffer.from(Float32Array.from([q.x, q.y, q.z, q.w]).buffer).toString('hex');
}

function expectQuaternion(actual: Quaternion, x: number, y: number, z: number, w: number): void {
  expect(actual.x).toBeCloseTo(x, 6);
  expect(actual.y).toBeCloseTo(y, 6);
  expect(actual.z).toBeCloseTo(z, 6);
  expect(actual.w).toBeCloseTo(w, 6);
}

describe('quaternionFromAxisAngle', () => {
  it('sets the vector part to the axis times sin(angle / 2) and w to cos(angle / 2)', () => {
    expectQuaternion(TURN_ABOUT_Z, 0, 0, 0.24740396, 0.9689124);
  });

  it('gives the all-zero quaternion for a zero axis, as the Quaternion constructor does (edge case)', () => {
    expectQuaternion(quaternionFromAxisAngle({ x: 0, y: 0, z: 0 }, 1), 0, 0, 0, 0);
  });
});

describe('quaternionMultiply', () => {
  it('applies the right quaternion first, as Quaternion::operator* does', () => {
    expectQuaternion(
      quaternionMultiply(TURN_ABOUT_Z, TURN_ABOUT_X),
      0.78812844,
      0.20124222,
      0.1439107,
      0.5636
    );
  });

  it('sums each component left to right, to the float32 bits Godot 4.6.3 gives', () => {
    const f = Math.fround;
    const left = { x: f(0.683), y: f(0.045), z: f(0.366), w: f(-0.55) };
    const right = { x: f(0.533), y: f(-0.504), z: f(0.453), w: f(-0.531) };
    const bits = new Uint8Array(Float32Array.from(Object.values(quaternionMultiply(left, right))).buffer);
    expect(Buffer.from(bits).toString('hex')).toBe('0fe6e6bed4510e3e6ecc4fbf03455cbe');
  });
});

describe('quaternionInverse', () => {
  it('negates the vector part of a unit quaternion', () => {
    expectQuaternion(quaternionInverse(TURN_ABOUT_Z), 0, 0, -0.24740396, 0.9689124);
  });
});

describe('normalizedQuaternion', () => {
  it('divides the four components by the length', () => {
    expectQuaternion(
      normalizedQuaternion({ x: 0.2, y: 0.4, z: 0.1, w: 0.8 }),
      0.21693043,
      0.43386087,
      0.10846522,
      0.86772174
    );
  });
});

describe('quaternionSlerp', () => {
  it('turns a fraction of the way along the shorter arc', () => {
    expectQuaternion(quaternionSlerp(TURN_ABOUT_Z, TURN_ABOUT_X, 0.3), 0.28310537, 0, 0.18842825, 0.9403968);
  });

  it('interpolates linearly when the two quaternions nearly coincide (edge case)', () => {
    const nearly = quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, 0.5000001);
    const halfway = quaternionSlerp(TURN_ABOUT_Z, nearly, 0.5);
    expect(halfway.z).toBeCloseTo(TURN_ABOUT_Z.z, 6);
  });

  it('gives the float32 bits Godot 4.6.3 gives near 180 degrees, with the float sine of weight * omega', () => {
    const f = Math.fround;
    const halfway = quaternionSlerp(
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: f(0.99999), z: 0, w: f(0.0044721) },
      0.5
    );
    expect(bitsOf(halfway)).toBe('00000000379d343f00000000756c353f');
  });

  it('gives the identity for a quaternion that is not normalised, as MATH_CHECKS does (edge case)', () => {
    const halfway = quaternionSlerp({ x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 0.8, z: 0, w: 0.8 }, 0.5);
    expect(halfway).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });

  it('takes the shorter arc when the dot product is negative (edge case)', () => {
    const flipped = { x: -TURN_ABOUT_Z.x, y: -TURN_ABOUT_Z.y, z: -TURN_ABOUT_Z.z, w: -TURN_ABOUT_Z.w };
    const result = quaternionSlerp(TURN_ABOUT_Z, flipped, 0.5);
    expectQuaternion(result, 0, 0, TURN_ABOUT_Z.z, TURN_ABOUT_Z.w);
  });
});

describe('quaternionArc between two bone vectors', () => {
  const x = { x: 1, y: 0, z: 0 };
  const y = { x: 0, y: 1, z: 0 };
  it('turns a scaled X to Y and reverses the turn on a vector', () => {
    const q = quaternionArc({ ...x, x: 4 }, y);
    expectQuaternion(q, 0, 0, Math.SQRT1_2, Math.SQRT1_2);
    expect(quaternionXformInverse(q, y)).toEqual({ x: expect.closeTo(1, 6), y: expect.closeTo(0, 6), z: 0 });
  });
  it('normalizes the arc even when the vectors are nearly opposite', () => {
    const q = quaternionArc(x, { x: -1, y: 0.001, z: 0 });
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 6);
    expect(q.w).toBeGreaterThan(0);
  });
  it('keeps a parallel vector fixed', () => expectQuaternion(quaternionArc(x, x), 0, 0, 0, 1));
  it('chooses Godot’s perpendicular for opposite directions', () => {
    expectQuaternion(quaternionArc(x, { ...x, x: -1 }), 0, 0, 1, 0);
    expectQuaternion(quaternionArc(y, { ...y, y: -1 }), 0, 0, -1, 0);
  });
});

describe('quaternionLength', () => {
  it('includes the scalar part and all three vector components', () => {
    expect(quaternionLength({ x: 1, y: 2, z: 2, w: 4 })).toBe(5);
  });

  it('propagates a nonnumeric component', () => {
    expect(quaternionLength({ x: 0, y: NaN, z: 0, w: 1 })).toBeNaN();
  });

  it('rounds a tiny projected rotation to unit length in float32', () => {
    expect(quaternionLength({ x: 0, y: 0, z: 0.0001, w: 1 })).toBe(1);
  });
});

describe('quaternionAngleTo', () => {
  it('returns the shorter arc in radians', () => {
    expect(quaternionAngleTo(QUATERNION_IDENTITY, TURN_ABOUT_Z)).toBeCloseTo(0.5, 6);
  });
  it('treats opposite signs as the same rotation', () => {
    expect(quaternionAngleTo(QUATERNION_IDENTITY, { ...QUATERNION_IDENTITY, w: -1 })).toBe(0);
  });
  it('clamps a dot product above one', () => {
    expect(quaternionAngleTo(QUATERNION_IDENTITY, { ...QUATERNION_IDENTITY, w: 1.00001 })).toBe(0);
  });
});

describe('interpolateViaRest', () => {
  it('applies a fraction of the turn relative to a rotated rest', () => {
    const to = quaternionMultiply(TURN_ABOUT_X, TURN_ABOUT_Z);
    expectQuaternion(
      interpolateViaRest(QUATERNION_IDENTITY, to, 0.5, TURN_ABOUT_X),
      0,
      0,
      0.12467473,
      0.99219767
    );
  });
  it('keeps the starting rotation at zero weight', () => {
    expectQuaternion(
      interpolateViaRest(TURN_ABOUT_Z, TURN_ABOUT_X, 0, QUATERNION_IDENTITY),
      0,
      0,
      0.24740396,
      0.9689124
    );
  });
  it('returns identity for a non-unit rest', () => {
    expect(interpolateViaRest(TURN_ABOUT_Z, TURN_ABOUT_X, 1, { ...QUATERNION_IDENTITY, w: 2 })).toEqual(
      QUATERNION_IDENTITY
    );
  });
});
