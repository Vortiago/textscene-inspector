import { describe, expect, it } from 'vitest';
import { canStepShaderTime } from './shaderTime.mjs';

describe('canStepShaderTime', () => {
  it.each([0, 0.014, 3.2, 10000000000000042])('accepts a finite step of %s seconds', (seconds) => {
    expect(canStepShaderTime(seconds)).toBe(true);
  });

  it.each([-1, NaN, Infinity, null, '2'])('refuses an invalid step of %j', (seconds) => {
    expect(canStepShaderTime(seconds)).toBe(false);
  });

  it('refuses a finite double that overflows the scene frame step', () => {
    expect(canStepShaderTime(2 ** 127)).toBe(true);
    expect(canStepShaderTime(2 ** 128)).toBe(false);
  });
});
