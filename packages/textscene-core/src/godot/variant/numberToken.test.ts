import { describe, expect, it } from 'vitest';
import { integerToken64, isFloatToken, numberTokenValue } from './numberToken.js';

describe('isFloatToken', () => {
  it.each(['1.', '1.5', '1e3', '-2E1', '6.1e-'])('reads %s as a FLOAT', (text) => {
    expect(isFloatToken(text)).toBe(true);
  });

  it.each(['0', '-1', '007', '99999999999999999999'])('reads %s as an INT', (text) => {
    expect(isFloatToken(text)).toBe(false);
  });
});

describe('integerToken64', () => {
  it.each([
    ['007', 7n],
    ['-9223372036854775808', -(2n ** 63n)],
    ['9223372036854775808', -(2n ** 63n)],
    ['99999999999999999999', 2n ** 63n - 1n],
    ['-99999999999999999999', -(2n ** 63n)],
  ])('reads %s as Godot does', (text, value) => {
    expect(integerToken64(text)).toBe(value);
  });
});

// Each expected value is what `str_to_var` of Godot 4.6.3 returns.
describe('numberTokenValue', () => {
  it.each([
    ['0.1', 0.1],
    ['-0.70710677', -0.70710677],
    ['3.14159265358979', 3.14159265358979],
    ['5.e2', 500],
    ['12345e-308', 1.2345e-304],
    ['1.7976931348623157e308', Number.MAX_VALUE],
    ['1234567890123456', 1234567890123456],
  ])('reads %s as the nearest double', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });

  it.each([
    ['1e-308', 1e-308],
    ['0.1e-307', 1e-308],
    ['1.5e-308', 0],
    ['100e-310', 0],
    ['2.2250738585072014e-308', 0],
    ['1e-320', 0],
    ['-1e-320', -0],
  ])('reads %s as %s, zero where the exponent less the decimals is under -308', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });

  it.each([
    ['0.00000000000000001', 1e-17],
    ['0.000000000000000001', 0],
    ['0.00000000000000000123', 0],
    ['1234567890123456789.0', 1.2345678901234568e18],
  ])('reads the first 18 digits of %s, a leading zero included', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });

  it.each([
    ['6.1e-', 61],
    ['-6.1e', -61],
    ['61.25e-', 6125],
    ['6e+', 6],
  ])('drops the decimal point of %s, which has no exponent digit', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });

  it.each([
    ['1e999', Infinity],
    ['0e999', NaN],
    ['1e4294967296', 1],
  ])('reads %s as %s', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });

  it.each([
    ['99999999999999999999', 2 ** 63],
    ['9223372036854775808', -(2 ** 63)],
  ])('reads %s through the int64 that an INT holds', (text, value) => {
    expect(numberTokenValue(text)).toBe(value);
  });
});
