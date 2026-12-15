import { describe, expect, it } from 'vitest';
import { arithmeticLane, convertedLane } from './lanes.js';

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
