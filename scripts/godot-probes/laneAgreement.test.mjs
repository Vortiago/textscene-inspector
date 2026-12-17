import { describe, expect, it } from 'vitest';
import { lanesAgree, ulpDistance, ulpDistanceThroughZero } from './laneAgreement.mjs';

const QUIET_NAN = 0x7fc00000;
const NEGATIVE_QUIET_NAN = 0xffc00000;

describe('whether a lane agrees with Godot', () => {
  it('passes a float NaN lane of either sign', () => {
    expect(lanesAgree(QUIET_NAN, NEGATIVE_QUIET_NAN, true)).toBe(true);
  });

  it('fails a float NaN lane against zero', () => {
    expect(lanesAgree(QUIET_NAN, 0, true)).toBe(false);
  });

  it('fails a float NaN lane against an infinity', () => {
    expect(lanesAgree(QUIET_NAN, 0x7f800000, true)).toBe(false);
  });

  it('fails negative zero against positive zero', () => {
    expect(lanesAgree(0x80000000, 0, true)).toBe(false);
  });

  it('compares an int lane bit for bit, even with the bits of two NaNs', () => {
    expect(lanesAgree(QUIET_NAN, NEGATIVE_QUIET_NAN, false)).toBe(false);
  });
});

describe('the steps between two floats', () => {
  const ONE = 0x3f800000;
  const NEGATIVE_ONE = 0xbf800000;
  const SMALLEST = 1;
  const NEGATIVE_SMALLEST = 0x80000001;

  it('is infinite across a sign change', () => {
    expect(ulpDistance(ONE, NEGATIVE_ONE)).toBe(Infinity);
  });

  it('is infinite between the two zeros', () => {
    expect(ulpDistance(0, 0x80000000)).toBe(Infinity);
  });

  it('counts the steps between neighbours of one sign', () => {
    expect(ulpDistance(ONE, ONE + 3)).toBe(3);
  });

  it('counts the steps through zero between the smallest floats of two signs', () => {
    expect(ulpDistanceThroughZero(SMALLEST, NEGATIVE_SMALLEST)).toBe(2);
  });

  it('counts no step between the two zeros through zero', () => {
    expect(ulpDistanceThroughZero(0, 0x80000000)).toBe(0);
  });
});
