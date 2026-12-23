/**
 * The INT token: `get_token` reads a number as an int until a `.` or an
 * exponent makes it a float (`variant_parser.cpp:420-451`, `:486-489`).
 */

import { describe, expect, it } from 'vitest';
import { INT_TOKEN_RE, matchedFloat, parseGodotFloat } from './number.js';

describe('INT_TOKEN_RE', () => {
  it.each(['0', '-1', '4294967295', '007'])('reads %s as an INT token', (text) => {
    expect(INT_TOKEN_RE.test(text)).toBe(true);
  });

  it.each(['1.0', '1.', '1e3', '-2E1'])('leaves %s to the FLOAT token', (text) => {
    expect(INT_TOKEN_RE.test(text)).toBe(false);
  });

  it.each(['+1', '0x1F', '', '-', '1 2'])('refuses %j, which get_token reads as no number', (text) => {
    expect(INT_TOKEN_RE.test(text)).toBe(false);
  });
});

describe('parseGodotFloat', () => {
  it.each([
    ['1e-320', 0],
    [' 6.1e- ', 61],
    ['0e999', NaN],
    ['nan', NaN],
    ['99999999999999999999', 2 ** 63],
  ])('reads %j as Godot does', (text, value) => {
    expect(parseGodotFloat(text)).toBe(value);
  });

  it.each(['75abc', '1.2.3', 'Infinity', ''])('gives null for %j, which is no number', (text) => {
    expect(parseGodotFloat(text)).toBeNull();
  });
});

describe('matchedFloat', () => {
  it('reads a component as Godot does', () => {
    expect(['1e-320', '6.1e-', '0.5'].map(matchedFloat)).toEqual([0, 61, 0.5]);
  });

  it.each(['', 'inf', '-inf', 'inf_neg', 'nan'])(
    'gives NaN for %j, which states no finite number',
    (text) => {
      expect(matchedFloat(text)).toBeNaN();
    }
  );
});
