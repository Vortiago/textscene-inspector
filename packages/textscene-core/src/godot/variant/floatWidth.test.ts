import { describe, expect, it } from 'vitest';
import { realSlotValue, storedFloat } from './floatWidth';

describe('storedFloat', () => {
  it('rounds to the nearest float32', () => {
    expect(storedFloat(90.0000001, 'float32')).toBe(90);
    expect(storedFloat(-1e-46, 'float32')).toBe(-0);
    expect(storedFloat(1e39, 'float32')).toBe(Infinity);
  });

  it('keeps a double', () => {
    expect(storedFloat(90.0000001, 'float64')).toBe(90.0000001);
  });

  it('keeps nan at either width', () => {
    expect(storedFloat(NaN, 'float32')).toBeNaN();
    expect(storedFloat(NaN, 'float64')).toBeNaN();
  });
});

describe('realSlotValue', () => {
  it('reads a literal as the float32 the slot stores', () => {
    expect(realSlotValue('89.9999999')).toBe(90);
    expect(realSlotValue('true')).toBe(1);
  });

  it('keeps inf and nan', () => {
    expect(realSlotValue('inf')).toBe(Infinity);
    expect(realSlotValue('nan')).toBeNaN();
  });

  it('answers null for text the tokenizer refuses', () => {
    expect(realSlotValue('"1"')).toBeNull();
  });
});
