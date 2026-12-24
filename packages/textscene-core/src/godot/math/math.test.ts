/**
 * The engine math facts, pinned where a hand-rolled copy got them wrong.
 *
 * Each `smoothstep` case below is one of the three ways the two private copies
 * diverged before they were folded into this module.
 */
import { describe, it, expect } from 'vitest';
import {
  cMax,
  cMin,
  cubicInterpolatef,
  isUnitWithinEpsilon,
  degToRad,
  degToRadf,
  multiplyColor,
  multiplyColorInto,
  radToDeg,
  radToDegf,
  lerpAngle,
  lerpColor,
  lerpf,
  pingpong,
  remapf,
  CMP_EPSILON,
  bezierDerivativef,
  bezierInterpolatef,
  isZeroApprox,
  isEqualApprox,
  sign,
  round,
  smoothstep,
  snapped,
  posmod,
  fposmodp,
  rgbaEquals,
} from './math.js';

describe('degToRadf', () => {
  it('multiplies by the float constant, so it can land a float below the rounded double answer', () => {
    // `(float)PI / 180.0f` (`math_funcs.h:325-327`) is 1.7453292e-2 in float, not the double's
    // 1.7453292519943295e-2: this degree count rounds to another float under each.
    const degrees = -682.46417236328125;
    expect(degToRadf(degrees)).toBe(-11.911246299743652);
    expect(Math.fround(degToRad(degrees))).toBe(-11.911247253417969);
  });
});

describe('degToRad', () => {
  it('turns degrees into radians', () => {
    expect(degToRad(180)).toBe(Math.PI);
  });

  it('multiplies by PI / 180 as Godot does, which rounds differently from (d * PI) / 180', () => {
    expect(degToRad(3)).toBe(0.05235987755982989);
  });

  it('keeps a non-finite value non-finite (edge case)', () => {
    expect(degToRad(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('radToDegf', () => {
  it('turns radians into degrees with the float constant 180.0f / (float)PI (math_funcs.h:332-334)', () => {
    expect(radToDegf(Math.PI)).toBe(180);
    expect(radToDegf(13)).toBe(744.8450927734375);
  });
});

describe('radToDeg', () => {
  it('turns radians into degrees', () => {
    expect(radToDeg(Math.PI)).toBe(180);
  });

  it('multiplies by 180 / PI as Godot does, which rounds differently from (r * 180) / PI', () => {
    expect(radToDeg(0.1)).toBe(5.729577951308233);
  });

  it('keeps a non-finite value non-finite (edge case)', () => {
    expect(radToDeg(Number.NEGATIVE_INFINITY)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe('CMP_EPSILON', () => {
  it('is math_defs.h:50, not the 1e-6 a private copy stood in with', () => {
    expect(CMP_EPSILON).toBe(0.00001);
  });
});

describe('sign', () => {
  it('is +1, -1 or 0, with zero unsigned', () => {
    expect(sign(3.5)).toBe(1);
    expect(sign(-3.5)).toBe(-1);
    expect(sign(0)).toBe(0);
    expect(sign(-0)).toBe(0);
  });

  it('reads NaN as 0, where Math.sign reads NaN', () => {
    // Both of `SIGN`'s comparisons are false for NaN, so it falls through to
    // the 0 branch. This is the whole reason the engine's spelling is
    // transcribed rather than delegated.
    expect(sign(NaN)).toBe(0);
    expect(Math.sign(NaN)).toBeNaN();
  });

  it('signs the infinities', () => {
    expect(sign(Infinity)).toBe(1);
    expect(sign(-Infinity)).toBe(-1);
  });
});

describe('isZeroApprox', () => {
  it('accepts what is within the tolerance and rejects what is not', () => {
    expect(isZeroApprox(0)).toBe(true);
    expect(isZeroApprox(5e-6)).toBe(true);
    expect(isZeroApprox(-5e-6)).toBe(true);
    expect(isZeroApprox(2e-5)).toBe(false);
  });

  it('calls a non-finite value non-zero, which the guarded setters rely on', () => {
    expect(isZeroApprox(NaN)).toBe(false);
    expect(isZeroApprox(Infinity)).toBe(false);
  });
});

describe('isEqualApprox', () => {
  it('compares two infinities of the same sign equal, via the exact branch', () => {
    expect(isEqualApprox(Infinity, Infinity)).toBe(true);
    expect(isEqualApprox(Infinity, -Infinity)).toBe(false);
  });

  it('scales the tolerance by the LEFT operand, so it is asymmetric', () => {
    // 1e6 * CMP_EPSILON is 10, so a gap of 5 is within tolerance from the large
    // side and nowhere near it from the small one.
    expect(isEqualApprox(1e6, 1e6 - 5)).toBe(true);
    expect(isEqualApprox(5, 0)).toBe(false);
  });
});

describe('smoothstep', () => {
  it('is the Hermite curve between the edges', () => {
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 12);
    expect(smoothstep(0, 1, 0.25)).toBeCloseTo(0.15625, 12);
  });

  it('clamps outside the span rather than extrapolating', () => {
    expect(smoothstep(0, 1, -3)).toBe(0);
    expect(smoothstep(0, 1, 4)).toBe(1);
  });

  it('answers 0 AT the lower edge of a degenerate span, not 1', () => {
    // math_funcs.h:571 is `p_s <= p_from ? 0.0 : 1.0`. A copy written from the
    // formula spelled it `<`, which inverts this exact point.
    expect(smoothstep(1, 1, 1)).toBe(0);
    expect(smoothstep(1, 1, 1.5)).toBe(1);
    expect(smoothstep(1, 1, 0.5)).toBe(0);
  });

  it('steps for edges that are merely CLOSE, not only identical', () => {
    // The guard is `is_equal_approx` (math_funcs.h:569). With `==` this pair
    // divides by 1e-9 and the curve degenerates into a near-vertical ramp.
    const from = 1;
    const to = 1 + 1e-9;
    expect(smoothstep(from, to, 1 + 5e-10)).toBe(1);
    expect(Number.isNaN(smoothstep(from, to, from))).toBe(false);
  });

  it('answers an inverted degenerate pair from the other side', () => {
    // math_funcs.h:573 is `p_s <= p_to ? 1.0 : 0.0`, measured against `to`, now the lower of the
    // pair, which a single `x < from` cannot express. So `x` at `from` sits above the span and reads 0.
    expect(smoothstep(1, 1 - 1e-9, 1)).toBe(0);
    expect(smoothstep(1, 1 - 1e-9, 0)).toBe(1);
    expect(smoothstep(1, 1 - 1e-9, 2)).toBe(0);
  });

  it('descends when the span is inverted and wide', () => {
    expect(smoothstep(1, 0, 0.25)).toBeCloseTo(0.84375, 12);
  });
});

describe('round', () => {
  it('rounds to the nearest whole number', () => {
    expect(round(2.4)).toBe(2);
    expect(round(-2.6)).toBe(-3);
  });

  it('rounds a half away from zero on both sides', () => {
    expect(round(2.5)).toBe(3);
    expect(round(-2.5)).toBe(-3);
  });

  it('keeps NaN and an infinity', () => {
    expect(round(NaN)).toBeNaN();
    expect(round(-Infinity)).toBe(-Infinity);
  });
});

describe('snapped', () => {
  it('rounds to the nearest multiple of the step', () => {
    expect(snapped(7.4, 2)).toBe(8);
    expect(snapped(6.9, 2)).toBe(6);
  });

  it('breaks a tie upwards, negative values included (edge case)', () => {
    // floor(-1.5 + 0.5) = -1, where a round half away from zero gives -2.
    expect(snapped(-3, 2)).toBe(-2);
    expect(snapped(3, 2)).toBe(4);
  });

  it('returns the value unchanged for a zero step', () => {
    expect(snapped(1.2345, 0)).toBe(1.2345);
  });

  it('passes nan through (error case)', () => {
    expect(snapped(Number.NaN, 1)).toBeNaN();
  });
});

/** A float32 from its IEEE bits, as Godot printed it. */
const float32 = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!;
const f = Math.fround;

describe('lerpf', () => {
  it('rounds each step in float, landing on the value Godot computes', () => {
    // A Gradient's red at offset 0.1 between stops at 0 (0.1) and 0.3 (0.9).
    expect(lerpf(f(0.1), f(0.9), f(f(0.1) / f(0.3)))).toBe(float32(0x3ebbbbba));
  });

  it('gives the end points at weights 0 and 1 (edge case)', () => {
    expect(lerpf(f(0.2), f(0.7), 0)).toBe(f(0.2));
    expect(lerpf(f(0.2), f(0.7), 1)).toBe(f(0.7));
  });
});

describe('remapf', () => {
  it('maps the ends of the input range to the ends of the output range', () => {
    expect(remapf(2, 2, 6, 0.4, 0)).toBe(f(0.4));
    expect(remapf(6, 2, 6, 0.4, 0)).toBe(0);
  });

  it('maps a point in between linearly, with the output range running down', () => {
    expect(remapf(0.5, 0, 1, 0.4, 0)).toBeCloseTo(0.2, 7);
  });

  it('answers NaN for an empty input range, as Godot does for a mesh with no glyph box (edge case)', () => {
    expect(remapf(1, Infinity, -Infinity, 0, 1)).toBeNaN();
  });
});

describe('cubicInterpolatef', () => {
  it('passes through the end points at weights 0 and 1', () => {
    expect(cubicInterpolatef(f(0.2), f(0.7), f(0.1), f(0.9), 0)).toBe(f(0.2));
    expect(cubicInterpolatef(1, 3, 0, 4, 1)).toBe(3);
  });

  it('follows a straight line when the neighbours continue it (edge case)', () => {
    expect(cubicInterpolatef(1, 2, 0, 3, 0.5)).toBe(1.5);
  });
});

describe('lerpColor', () => {
  const black = { r: 0, g: 0, b: 0, a: 0 };
  const white = { r: 1, g: 1, b: 1, a: 1 };

  it('blends each channel, alpha included', () => {
    expect(lerpColor(black, { r: 1, g: 0.5, b: 0.25, a: 1 }, 0.5)).toEqual({
      r: 0.5,
      g: 0.25,
      b: 0.125,
      a: 0.5,
    });
  });

  it('answers the start at weight 0 and the end at weight 1', () => {
    expect([lerpColor(black, white, 0), lerpColor(black, white, 1)]).toEqual([black, white]);
  });

  it('extrapolates past the end, as Godot does not clamp the weight (edge case)', () => {
    expect(lerpColor(black, white, 2)).toEqual({ r: 2, g: 2, b: 2, a: 2 });
  });
});

describe('posmod', () => {
  it('folds a negative dividend into the divisor range', () => {
    expect(posmod(-1, 2)).toBe(1);
  });

  it('keeps a positive dividend as the remainder', () => {
    expect(posmod(5, 3)).toBe(2);
  });

  it('follows a negative divisor below zero', () => {
    expect(posmod(1, -2)).toBe(-1);
  });
});

describe('fposmodp', () => {
  it('folds a negative angle into the positive range', () => {
    expect(fposmodp(-90, 360)).toBe(270);
  });

  it('returns positive zero for a negative multiple', () => {
    expect(fposmodp(-720, 360)).toBe(0);
  });
});

describe('bezierInterpolatef', () => {
  it('returns the end values exactly at t = 0 and t = 1', () => {
    expect(bezierInterpolatef(1, 5, -3, 7, 0)).toBe(1);
    expect(bezierInterpolatef(1, 5, -3, 7, 1)).toBe(7);
  });

  it('rounds the result to single precision', () => {
    const single = bezierInterpolatef(0, 0.1, 0.2, 1, 0.3);

    expect(single).toBe(Math.fround(single));
  });

  it('weights the four control values 1:3:3:1 at the midpoint', () => {
    expect(bezierInterpolatef(0, 8, 16, 8, 0.5)).toBe((0 + 3 * 8 + 3 * 16 + 8) / 8);
  });

  it('is linear when the handles sit a third of the way along a straight span (edge case)', () => {
    expect(bezierInterpolatef(0, 10, 20, 30, 0.25)).toBeCloseTo(7.5, 5);
  });
});

describe('multiplyColor', () => {
  it('multiplies each channel and rounds it to single precision', () => {
    const product = multiplyColor({ r: 0.3, g: 1, b: 0.5, a: 0.7 }, { r: 0.3, g: 0.1, b: 1, a: 0.7 });
    expect(product).toEqual({
      r: Math.fround(0.09),
      g: Math.fround(0.1),
      b: 0.5,
      a: Math.fround(0.49),
    });
  });
});

describe('multiplyColorInto', () => {
  it('writes the rounded product into the colour it is given', () => {
    const out = { r: 9, g: 9, b: 9, a: 9 };

    expect(multiplyColorInto(out, { r: 0.3, g: 1, b: 0.5, a: 0.7 }, { r: 0.3, g: 0.1, b: 1, a: 0.7 })).toBe(
      out
    );
    expect(out).toEqual({ r: Math.fround(0.09), g: Math.fround(0.1), b: 0.5, a: Math.fround(0.49) });
  });

  it('reads each channel before it writes it, so the out colour may be an operand (edge case)', () => {
    const color = { r: 0.5, g: 0.25, b: 2, a: 1 };

    multiplyColorInto(color, color, { r: 2, g: 4, b: 0.5, a: 0.5 });
    expect(color).toEqual({ r: 1, g: 1, b: 1, a: 0.5 });
  });
});

// `lerp_angle(0.4, -2.0, 0.25)` and `lerp_angle(3.0, -3.0, 0.5)` on Godot 4.6.3.
describe('lerpAngle', () => {
  it('turns the short way', () => {
    expect(lerpAngle(0.4, -2, 0.25)).toBeCloseTo(-0.2, 6);
  });

  it('crosses the half turn where that is shorter', () => {
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 6);
  });
});

describe('isUnitWithinEpsilon', () => {
  it('takes a value within UNIT_EPSILON of 1', () => {
    expect(isUnitWithinEpsilon(1.0009)).toBe(true);
    expect(isUnitWithinEpsilon(0.9991)).toBe(true);
  });

  it('refuses a value UNIT_EPSILON or more away from 1', () => {
    expect(isUnitWithinEpsilon(1.0011)).toBe(false);
    expect(isUnitWithinEpsilon(4)).toBe(false);
  });

  it('compares the float difference with the float UNIT_EPSILON (edge case)', () => {
    expect(isUnitWithinEpsilon(1 + Math.fround(0.001))).toBe(false);
    expect(isUnitWithinEpsilon(1)).toBe(true);
  });
});

describe('cMin', () => {
  it('gives the smaller operand', () => {
    expect(cMin(1, 2)).toBe(1);
  });

  it('gives the second operand where either is NaN, as Godot MIN does', () => {
    expect([cMin(NaN, 1), cMin(1, NaN)]).toEqual([1, NaN]);
  });
});

describe('cMax', () => {
  it('gives the larger operand', () => {
    expect(cMax(1, 2)).toBe(2);
  });

  it('gives the second operand where either is NaN, as Godot MAX does', () => {
    expect([cMax(NaN, 1), cMax(1, NaN)]).toEqual([1, NaN]);
  });
});

describe('bezierDerivativef', () => {
  it('gives three times the first handle offset at t = 0 and the last at t = 1', () => {
    expect(bezierDerivativef(1, 5, -3, 7, 0)).toBe(12);
    expect(bezierDerivativef(1, 5, -3, 7, 1)).toBe(30);
  });

  it('is the span length on a straight span with handles at the thirds', () => {
    expect(bezierDerivativef(0, 10, 20, 30, 0.4)).toBe(30);
  });

  it('rounds the result to single precision', () => {
    const single = bezierDerivativef(0, 0.1, 0.2, 1, 0.3);

    expect(single).toBe(Math.fround(single));
  });
});

describe('rgbaEquals', () => {
  it('is true for equal channels and false when one channel differs', () => {
    const color = { r: 0.25, g: 0.5, b: 0.75, a: 1 };
    expect(rgbaEquals(color, { ...color })).toBe(true);
    expect(rgbaEquals(color, { ...color, a: 0.5 })).toBe(false);
  });
});

describe('pingpong', () => {
  it('folds a value back at the length and again at 0', () => {
    const folded = [0, 1, 2, 3, 4, 5, 6, 7].map((value) => pingpong(value, 3));
    expect(folded).toEqual([0, 1, 2, 3, 2, 1, 0, 1]);
  });

  it('folds a negative value about 0', () => {
    expect([-1, -2, -3, -4].map((value) => pingpong(value, 3))).toEqual([1, 2, 3, 2]);
  });

  it('gives 0 for a length of 0', () => {
    expect(pingpong(5, 0)).toBe(0);
  });
});
