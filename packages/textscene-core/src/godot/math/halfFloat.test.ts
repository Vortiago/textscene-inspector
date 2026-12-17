import { describe, expect, it } from 'vitest';
import { halfToFloat, makeHalfFloat, roundToHalf } from './halfFloat.js';

// Each pair is Godot 4.6.3's `encode_half` then `decode_u16`, and `decode_half`, of the value.
const GODOT_HALVES: readonly (readonly [number, number, number])[] = [
  [Number.NaN, 32767, Number.NaN],
  [Infinity, 31744, Infinity],
  [-Infinity, 64512, -Infinity],
  [1, 15360, 1],
  [-2.5, 49408, -2.5],
  [65504, 31743, 65504],
  [65520, 31743, 65504],
  [1e-5, 0, 0],
  [6.1e-5, 0, 0],
  [6.104e-5, 1024, 0.00006103515625],
  [1.00097656, 15361, 1.0009765625],
  [1.0009, 15360, 1],
  [0.1, 11878, 0.0999755859375],
];

describe('makeHalfFloat', () => {
  it.each(GODOT_HALVES)('gives the half bits Godot gives for %d', (value, half) => {
    expect(makeHalfFloat(value)).toBe(half);
  });
});

describe('halfToFloat', () => {
  it.each(GODOT_HALVES)('reads back the float Godot reads for %d', (_value, half, float) => {
    expect(halfToFloat(half)).toBe(float);
  });

  it('reads a denormal half', () => {
    expect(halfToFloat(1)).toBe(2 ** -24);
  });
});

const HALF_INFINITY = 0x7c00;
const HALF_NAN = 0x7e00;
const LEAST_DENORMAL = 2 ** -24;

describe('roundToHalf', () => {
  it.each([
    [1, 15360],
    [-2.5, 49408],
    [0.1, 11878],
    [65504, 31743],
    [2 ** -14, 1024],
  ])('gives the half bits of the exact or nearest half of %d', (value, half) => {
    expect(roundToHalf(value)).toBe(half);
  });

  it('rounds a tie to the even neighbour', () => {
    expect(roundToHalf(1 + 2 ** -11)).toBe(15360);
    expect(roundToHalf(1 + 3 * 2 ** -11)).toBe(15362);
  });

  it('rounds the largest tie below infinity up into infinity', () => {
    expect(roundToHalf(65520)).toBe(HALF_INFINITY);
    expect(roundToHalf(65519)).toBe(31743);
  });

  it('keeps the sign of infinity and of a value too large for a half', () => {
    expect(roundToHalf(Infinity)).toBe(HALF_INFINITY);
    expect(roundToHalf(-Infinity)).toBe(0x8000 | HALF_INFINITY);
    expect(roundToHalf(-1e10)).toBe(0x8000 | HALF_INFINITY);
  });

  it('gives a quiet NaN', () => {
    expect(roundToHalf(Number.NaN)).toBe(HALF_NAN);
  });

  it('rounds a denormal to the nearest multiple of the least denormal half', () => {
    expect(roundToHalf(LEAST_DENORMAL)).toBe(1);
    expect(roundToHalf(1.5 * LEAST_DENORMAL + LEAST_DENORMAL / 4)).toBe(2);
    expect(roundToHalf(LEAST_DENORMAL / 2)).toBe(0);
    expect(roundToHalf(1.5 * LEAST_DENORMAL)).toBe(2);
  });

  it('keeps the sign of a value that rounds to zero', () => {
    expect(roundToHalf(-0)).toBe(0x8000);
    expect(roundToHalf(-1e-10)).toBe(0x8000);
    expect(roundToHalf(1e-10)).toBe(0);
  });
});
