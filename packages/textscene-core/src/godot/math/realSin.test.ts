import { describe, expect, it } from 'vitest';
import { cosReal, sinReal } from './realSin.js';

const f = Math.fround;

describe('sinReal', () => {
  it('rounds as glibc does where the correctly rounded sine is one bit lower', () => {
    expect(f(Math.sin(0.13817688822746277))).toBe(0.13773760199546814);
    expect(sinReal(0.13817688822746277)).toBe(0.13773761689662933);
  });

  it('fuses the multiply-adds, as the FMA build does', () => {
    expect(sinReal(53.42251968383789)).toBe(-0.015443959273397923);
  });

  it('reduces a large operand by 4/π to 192 bits', () => {
    expect(sinReal(f(1e30))).toBe(f(-0.791163445));
    expect(sinReal(f(-1e30))).toBe(f(0.791163445));
  });

  it('returns a tiny operand itself, keeping its sign', () => {
    expect(sinReal(-0)).toBe(-0);
    expect(sinReal(f(1e-30))).toBe(f(1e-30));
  });

  it('gives NaN for an infinite or NaN operand', () => {
    expect(sinReal(Infinity)).toBeNaN();
    expect(sinReal(NaN)).toBeNaN();
  });
});

describe('cosReal', () => {
  it('fuses the multiply-adds, as the FMA build does', () => {
    expect(cosReal(17.278738021850586)).toBe(-2.1572894183918834e-5);
  });

  it('reduces a large operand by 4/π to 192 bits', () => {
    expect(cosReal(f(1e30))).toBe(f(-0.61160481));
  });

  it('gives 1 for a tiny operand', () => {
    expect(cosReal(-0)).toBe(1);
  });

  it('gives NaN for an infinite operand', () => {
    expect(cosReal(-Infinity)).toBeNaN();
  });
});

const float32 = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!;

// At 0x3faa9b00 a one-bit cosine change flips the next reversal axis of a Curve3D frame.
it.each([
  [0, 0, 0x3f800000],
  [0x3f490fd9, 0x3f3504f2, 0x3f3504f4],
  [0x3faa9b00, 0x3f78c98b, 0x3e715bee],
  [0x3fc90fdb, 0x3f800000, 0xb33bbd2e],
  [0x40490fdb, 0xb3bbbd2e, 0xbf800000],
])('matches the native sine and cosine for binary32 angle bits %i', (angle, sine, cosine) => {
  expect([sinReal(float32(angle)), cosReal(float32(angle))]).toEqual([float32(sine), float32(cosine)]);
});
