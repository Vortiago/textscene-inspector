import { describe, expect, it } from 'vitest';
import { stringToDouble, stringToFloat32 } from './strtod.js';

describe('stringToDouble', () => {
  it('reads an ordinary decimal', () => {
    expect(stringToDouble('12.5')).toBe(12.5);
    expect(stringToDouble('-3')).toBe(-3);
  });

  // `if (is_empty()) return 0` (`ustring.cpp:2681-2683`).
  it('reads an empty string as zero', () => {
    expect(stringToDouble('')).toBe(0);
  });

  // Unlike the TSCN literal reader, `built_in_strtod` ignores trailing text.
  it('stops at the first character it cannot use', () => {
    expect(stringToDouble('75abc')).toBe(75);
    expect(stringToDouble('10%')).toBe(10);
  });

  it('reads text with no numeric prefix as zero', () => {
    expect(stringToDouble('top')).toBe(0);
    expect(stringToDouble('   ')).toBe(0);
  });

  it.each([
    [' \t\n+61.25suffix', 61.25],
    [' \r61', 0],
    ['\u00a061', 0],
    ['\f61', 0],
    ['\v61', 0],
    ['-0.61e+2suffix', -61],
    ['.615e2', 61.5],
    ['6.1e-', 61],
    ['0'.repeat(16) + '61tail', 61],
    ['0'.repeat(17) + '61tail', 60],
    ['0'.repeat(18) + '61tail', 0],
    ['61e4294967296', 61],
    ['61e-4294967296', 61],
    ['1e-999', 0],
  ] as const)('reads the numeric prefix of %j', (text, value) => {
    expect(stringToDouble(text)).toBe(value);
  });

  // Godot's tokenizer has no `Infinity` spelling, so neither does this.
  it('refuses JavaScript’s own infinity spellings, keeping the sign as built_in_strtod does', () => {
    expect(stringToDouble('Infinity')).toBe(0);
    expect(Object.is(stringToDouble('-Infinity'), -0)).toBe(true);
  });

  it('keeps an overflow as the infinity built_in_strtod returns', () => {
    expect(stringToDouble('1e400')).toBe(Infinity);
    expect(stringToDouble('-1e400')).toBe(-Infinity);
    expect(stringToDouble('1e999')).toBe(Infinity);
  });

  // The exponent saturates to 10^511, which is inf, and 0 times inf is nan (ustring.cpp:2556-2570).
  it('reads a zero mantissa under a saturated exponent as nan', () => {
    expect(stringToDouble('0e999')).toBe(Number.NaN);
  });

  it('keeps the sign of a text with no digit', () => {
    expect(Object.is(stringToDouble('-'), -0)).toBe(true);
  });
});

describe('stringToFloat32', () => {
  it('rounds the double to the nearest float', () => {
    expect(stringToFloat32('0.1')).toBe(Math.fround(0.1));
  });

  it('reads a text with no numeric prefix as zero', () => {
    expect(stringToFloat32('top')).toBe(0);
  });

  it('keeps a float overflow as infinity', () => {
    expect(stringToFloat32('1e39')).toBe(Infinity);
  });
});
