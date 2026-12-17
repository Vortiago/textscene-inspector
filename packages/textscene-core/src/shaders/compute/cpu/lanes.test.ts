import { describe, expect, it } from 'vitest';
import { arithmeticLane, convertedLane, isSignedInteger, laneBits, lanesOf, laneStorer } from './lanes.js';

describe('a 16-bit integer lane', () => {
  it('wraps a number to the low 16 bits, signed for int16', () => {
    expect(convertedLane('int', 'uint16', 65536 + 5)).toBe(5);
    expect(convertedLane('int', 'uint16', -1)).toBe(65535);
    expect(convertedLane('int', 'int16', 32768)).toBe(-32768);
    expect(convertedLane('int', 'int16', -32769)).toBe(32767);
  });

  it('wraps the result of an operation', () => {
    expect(arithmeticLane('OP_ADD', 'uint16')!(65535, 1)).toBe(0);
    expect(arithmeticLane('OP_MUL', 'int16')!(256, 256)).toBe(0);
    expect(arithmeticLane('OP_SHIFT_RIGHT', 'int16')!(-32768, 15)).toBe(-1);
  });

  it('converts a float by saturating to the 16-bit range', () => {
    expect(convertedLane('float', 'uint16', 65537.9)).toBe(65535);
    expect(convertedLane('float', 'int16', -70000)).toBe(-32768);
    expect(convertedLane('float', 'int16', -1.5)).toBe(-1);
  });
});

describe('laneStorer', () => {
  it('rounds a float lane to 32 bits', () => {
    expect(laneStorer('float')(0.1)).toBe(Math.fround(0.1));
  });

  it('rounds a float16 lane to the nearest half, ties to even', () => {
    expect(laneStorer('float16')(1 + 2 ** -11)).toBe(1);
    expect(laneStorer('float16')(1 + 3 * 2 ** -11)).toBe(1 + 2 ** -9);
  });

  it('wraps an int lane to a signed 32-bit number', () => {
    expect(laneStorer('int')(0x80000000)).toBe(-0x80000000);
  });

  it('wraps an unsigned lane to 32 bits, and a negative number to its top', () => {
    expect(laneStorer('uint')(-1)).toBe(0xffffffff);
    expect(laneStorer('uint')(0x100000000)).toBe(0);
  });

  it('wraps an int16 and a uint16 lane to 16 bits', () => {
    expect(laneStorer('int16')(0x8000)).toBe(-0x8000);
    expect(laneStorer('uint16')(-1)).toBe(0xffff);
  });
});

describe('isSignedInteger', () => {
  it.each(['int', 'int16'] as const)('holds %s signed', (scalar) => {
    expect(isSignedInteger(scalar)).toBe(true);
  });

  it.each(['uint', 'uint16', 'float', 'float16', 'bool'] as const)('holds %s not signed', (scalar) => {
    expect(isSignedInteger(scalar)).toBe(false);
  });
});

describe('laneBits', () => {
  it('cuts the upper bits of a sign-extended 16-bit lane', () => {
    expect(laneBits('int16', -1)).toBe(0xffff);
    expect(laneBits('uint16', 0x1ffff)).toBe(0xffff);
  });

  it('keeps a 16-bit lane that has no upper bits', () => {
    expect(laneBits('int16', 5)).toBe(5);
  });

  it('keeps a 32-bit lane whole', () => {
    expect(laneBits('int', -1)).toBe(-1);
    expect(laneBits('uint', 0xffffffff)).toBe(0xffffffff);
  });
});

describe('lanesOf', () => {
  it('gives a scalar as one lane', () => {
    expect(lanesOf(3)).toEqual([3]);
  });

  it('gives a vector as its own lanes', () => {
    const vector = [1, 2, 3];
    expect(lanesOf(vector)).toBe(vector);
  });

  it('gives a boolean as one lane', () => {
    expect(lanesOf(false)).toEqual([false]);
  });
});
