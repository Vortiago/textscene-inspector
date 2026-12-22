import { describe, expect, it } from 'vitest';
import {
  vector3IsZero,
  VECTOR3_ZERO,
  vector2Add,
  vector2AngleTo,
  vector2Length,
  vector2Max,
  vector2Scaled,
  vector2Sub,
  vector3Add,
  vector3Unit,
  vector3DotOf,
  vector3CrossOf,
  vector3IsEqualApprox,
  vector2IsEqualApprox,
  vector3Div,
  vector3Mul,
  vector3Sub,
  normalizedVector2,
  normalizeVector2Into,
  normalizedVector3,
  vector3NormalizeInto,
  vector3Cross,
  vector3CrossInto,
  vector3Dot,
  vector3DotComponents,
  vector3LengthSquared,
  vector3Lerp,
  vector3Maxf,
} from './vector';
import { storedReal } from './real';

describe('normalizedVector2', () => {
  it('scales a vector to unit length in single precision', () => {
    expect(normalizedVector2({ x: 3, y: -4 })).toEqual({ x: Math.fround(0.6), y: Math.fround(-0.8) });
  });

  it('leaves a zero vector zero, as Vector2::normalize does (edge case)', () => {
    expect(normalizedVector2({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('normalizeVector2Into', () => {
  it('writes the unit vector into the target it returns', () => {
    const out = { x: 9, y: 9 };
    expect(normalizeVector2Into(out, 3, -4)).toBe(out);
    expect(out).toEqual({ x: Math.fround(0.6), y: Math.fround(-0.8) });
  });

  it('writes a zero vector as it is (edge case)', () => {
    expect(normalizeVector2Into({ x: 9, y: 9 }, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('normalizeVector2Into edge cases', () => {
  it('keeps the sign of each component', () => {
    const out = { x: 0, y: 0 };
    normalizeVector2Into(out, -2, 0);
    expect(out).toEqual({ x: -1, y: 0 });
  });
});

describe('normalizedVector3', () => {
  it('scales a vector to unit length', () => {
    expect(normalizedVector3(3, 0, 4)).toEqual([Math.fround(0.6), 0, Math.fround(0.8)]);
  });

  it('keeps a negative component negative', () => {
    expect(normalizedVector3(0, -2, 0)).toEqual([0, -1, 0]);
  });

  it('leaves a zero vector zero, as Vector3::normalize does (edge case)', () => {
    expect(normalizedVector3(0, 0, 0)).toEqual([0, 0, 0]);
  });
});

describe('vector3NormalizeInto', () => {
  it('writes the unit vector into the one it is given', () => {
    const out = { x: 9, y: 9, z: 9 };

    expect(vector3NormalizeInto(out, 3, 0, 4)).toBe(out);
    expect(out).toEqual({ x: Math.fround(0.6), y: 0, z: Math.fround(0.8) });
  });

  it('writes zero for a zero vector (edge case)', () => {
    expect(vector3NormalizeInto({ x: 9, y: 9, z: 9 }, 0, 0, 0)).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('vector3Dot', () => {
  it('sums the products of the components', () => {
    expect(vector3Dot([1, 2, 3], [4, 5, 6])).toBe(32);
  });

  it('rounds each product and sum to single precision', () => {
    // In double precision 0.1 * 3 + 0 + 0 is 0.30000000000000004, not the float of 0.3.
    expect(vector3Dot([0.1, 0, 0], [3, 0, 0])).toBe(Math.fround(Math.fround(0.1) * 3));
  });
});

describe('vector3Cross', () => {
  it('turns +X and +Y into +Z', () => {
    expect(vector3Cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
  });

  it('turns two parallel vectors into zero', () => {
    expect(vector3Cross([1, 2, 3], [2, 4, 6])).toEqual([0, 0, 0]);
  });
});

describe('vector3Maxf', () => {
  it('raises each component below the floor to it, on its own', () => {
    expect(vector3Maxf({ x: 0.5, y: -3, z: 7 }, 1)).toEqual({ x: 1, y: 1, z: 7 });
  });
});

describe('vector3Lerp', () => {
  it('moves each component the given share of the way, in single precision', () => {
    expect(vector3Lerp({ x: 1, y: 2, z: 3 }, { x: -1, y: 0.5, z: 4 }, 0.35)).toEqual({
      x: Math.fround(0.3),
      y: Math.fround(1.475),
      z: Math.fround(3.35),
    });
  });

  it('extrapolates past the end for a weight above one (edge case)', () => {
    expect(vector3Lerp({ x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 3 }, 2)).toEqual({ x: 2, y: 4, z: 6 });
  });
});

describe('component-wise Vector3 arithmetic', () => {
  const a = { x: 0.1, y: 2, z: -3 };
  const b = { x: 0.2, y: 4, z: 0.5 };

  it('adds, subtracts, multiplies and divides each component, rounded to float', () => {
    expect(vector3Add(a, b)).toEqual({ x: Math.fround(0.1 + 0.2), y: 6, z: -2.5 });
    expect(vector3Sub(a, b)).toEqual({ x: Math.fround(0.1 - 0.2), y: -2, z: -3.5 });
    expect(vector3Mul(a, b)).toEqual({ x: Math.fround(0.1 * 0.2), y: 8, z: -1.5 });
    expect(vector3Div(a, b)).toEqual({ x: Math.fround(0.1 / 0.2), y: 0.5, z: -6 });
  });

  it('divides by zero to an infinity, as float division does (edge case)', () => {
    expect(vector3Div({ x: 1, y: -1, z: 0 }, { x: 0, y: 0, z: 0 }).y).toBe(-Infinity);
  });
});

// The expected numbers are what Godot 4.6.3's float `Vector2` prints for these inputs.
describe('component-wise Vector2 arithmetic', () => {
  const a = { x: storedReal(0.1), y: storedReal(0.7) };
  const b = { x: storedReal(0.2), y: storedReal(0.3) };

  it('adds and subtracts each component, rounded to float', () => {
    expect(vector2Add(a, b)).toEqual({ x: storedReal(0.300000011921), y: 1 });
    expect(vector2Sub(a, b)).toEqual({ x: storedReal(-0.10000000149), y: storedReal(0.399999976158) });
  });

  it('takes the larger of each component', () => {
    expect(vector2Max({ x: 1, y: 9 }, { x: 4, y: 2 })).toEqual({ x: 4, y: 9 });
  });

  it('keeps an infinite component and ignores a smaller one', () => {
    expect(vector2Max({ x: Number.POSITIVE_INFINITY, y: -1 }, { x: 3, y: -2 })).toEqual({
      x: Number.POSITIVE_INFINITY,
      y: -1,
    });
  });

  it('scales each component by a real_t', () => {
    expect(vector2Scaled(a, storedReal(0.3))).toEqual({
      x: storedReal(0.030000001192),
      y: storedReal(0.210000008345),
    });
  });

  it('measures the length in float', () => {
    expect(vector2Length({ x: storedReal(3.3), y: storedReal(-4.7) })).toBe(storedReal(5.742821216583));
  });
});

describe('vector3DotComponents', () => {
  it('rounds as vector3Dot does, over six components', () => {
    expect(vector3DotComponents(0.1, 0.2, 0.3, 3, 5, 7)).toBe(vector3Dot([0.1, 0.2, 0.3], [3, 5, 7]));
  });

  it('sums the products in order, each step rounded to single precision', () => {
    const f = Math.fround;
    expect(vector3DotComponents(0.1, 0.2, 0.3, 3, 5, 7)).toBe(f(f(f(0.1 * 3) + f(0.2 * 5)) + f(0.3 * 7)));
  });
});

describe('vector3LengthSquared', () => {
  it('sums the squares in order, each step rounded to single precision', () => {
    const f = Math.fround;
    expect(vector3LengthSquared(0.1, 0.2, 0.3)).toBe(f(f(f(0.1 * 0.1) + f(0.2 * 0.2)) + f(0.3 * 0.3)));
  });
});

describe('vector3CrossInto', () => {
  it('writes the cross product into the vector it is given', () => {
    const out = { x: 9, y: 9, z: 9 };

    expect(vector3CrossInto(out, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toBe(out);
    expect(out).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('reads both operands before it writes, so the out vector may be one of them (edge case)', () => {
    const a = { x: 1, y: 2, z: 3 };

    vector3CrossInto(a, a, { x: 4, y: 5, z: 6 });
    expect([a.x, a.y, a.z]).toEqual(vector3Cross([1, 2, 3], [4, 5, 6]));
  });
});

describe('vector2IsEqualApprox', () => {
  it('holds two vectors within Godot’s relative tolerance', () => {
    expect(vector2IsEqualApprox({ x: 1, y: 2 }, { x: 1.000001, y: 2.000001 })).toBe(true);
  });

  it('refuses a vector one component apart', () => {
    expect(vector2IsEqualApprox({ x: 1, y: 2 }, { x: 1, y: 2.01 })).toBe(false);
  });

  it('holds zero only to the absolute tolerance', () => {
    expect(vector2IsEqualApprox({ x: 0, y: 0 }, { x: 0.000009999999747378752, y: 0 })).toBe(false);
  });
});

describe('vector3IsEqualApprox', () => {
  const point = { x: 1, y: 2, z: 3 };

  it('compares every component with Godot’s relative tolerance', () => {
    expect(vector3IsEqualApprox(point, { x: 1.000001, y: 2.000001, z: 3.000001 })).toBe(true);
  });

  it.each([
    [0, 0.00000999999883788405, true],
    [0, 0.000009999999747378752, false],
    [2.0742416381835938, 2.0742623805999756, false],
    [2.0742623805999756, 2.0742416381835938, true],
  ] as const)('uses the strict stored float tolerance from %s to %s', (left, right, expected) => {
    expect(vector3IsEqualApprox({ ...point, x: left }, { ...point, x: right })).toBe(expected);
  });

  it.each(['x', 'y', 'z'])('rejects one separated component on %s', (axis) => {
    expect(vector3IsEqualApprox(point, { ...point, [axis]: 0 })).toBe(false);
  });
});

describe('vector2AngleTo', () => {
  const x = { x: 1, y: 0 };
  const y = { x: 0, y: 1 };

  it('measures signed angles', () => {
    expect(vector2AngleTo(x, y)).toBeCloseTo(Math.PI / 2);
    expect(vector2AngleTo(y, x)).toBeCloseTo(-Math.PI / 2);
  });

  it('returns zero for a zero projection', () => {
    expect(vector2AngleTo({ x: 0, y: 0 }, x)).toBe(0);
  });
});

describe('VECTOR3_ZERO', () => {
  it('provides a frozen origin', () => {
    expect(VECTOR3_ZERO).toEqual({ x: 0, y: 0, z: 0 });
    expect(Object.isFrozen(VECTOR3_ZERO)).toBe(true);
  });
});

describe('Vector3 object operations', () => {
  const x = { x: 1, y: 0, z: 0 };
  const y = { x: 0, y: 1, z: 0 };
  const invalid = { x: NaN, y: 0, z: 0 };

  it('normalizes a vector in float32', () => {
    expect(vector3Unit({ x: 3, y: 4, z: 0 })).toEqual({ x: Math.fround(0.6), y: Math.fround(0.8), z: 0 });
  });

  it('keeps zero at zero', () => {
    expect(vector3Unit(VECTOR3_ZERO)).toEqual(VECTOR3_ZERO);
  });

  it('propagates an invalid length', () => {
    expect(vector3Unit(invalid).y).toBeNaN();
  });

  it('rounds the dot product in float32', () => {
    expect(vector3DotOf(x, { ...x, x: 0.1 })).toBe(Math.fround(0.1));
  });

  it('returns zero for perpendicular vectors', () => {
    expect(vector3DotOf(x, y)).toBe(0);
  });

  it('propagates an invalid dot product component', () => {
    expect(vector3DotOf(invalid, x)).toBeNaN();
  });

  it('takes the right-handed cross product', () => {
    expect(vector3CrossOf(x, y)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('returns zero for parallel vectors', () => {
    expect(vector3CrossOf(x, x)).toEqual(VECTOR3_ZERO);
  });

  it('propagates an invalid cross product component', () => {
    expect(vector3CrossOf(invalid, y).z).toBeNaN();
  });
});

describe('vector3IsZero', () => {
  it('holds for the zero vector, a negative zero included', () => {
    expect(vector3IsZero({ x: -0, y: 0, z: -0 })).toBe(true);
  });

  it('fails for any non-zero component', () => {
    expect(vector3IsZero({ x: 0, y: 1e-30, z: 0 })).toBe(false);
  });

  it('fails for a NaN component, which equals nothing', () => {
    expect(vector3IsZero({ x: Number.NaN, y: 0, z: 0 })).toBe(false);
  });
});
