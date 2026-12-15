import { describe, expect, it } from 'vitest';
import { FLOAT_LANES } from '../caseResources.mjs';
import { callClassTolerance, hasFloatLanes, UNBOUNDED } from './callClassTolerance.mjs';

const probe = (body) => `vec4 probe(vec4 a0, float a1) { return ${body}; }`;

describe('callClassTolerance', () => {
  it('keeps the float lane tolerance for a program that calls no class', () => {
    expect(callClassTolerance(probe('a0 * a1 + sqrt(a0)'))).toEqual(FLOAT_LANES);
  });

  it('keeps the float lane tolerance for sin of a literal inside [-pi, pi]', () => {
    expect(callClassTolerance(probe('sin(vec4(1.5, .25, 3.0, -2.0))'))).toEqual(FLOAT_LANES);
  });

  it.each(['sin(a0)', 'cos(a0 * 2.0)', 'tan(vec4(19.79f))', 'sin(cos(1.0) + a1)'])(
    'leaves %s unbounded, as Vulkan bounds sin and cos only inside [-pi, pi]',
    (call) => {
      expect(callClassTolerance(probe(call))).toEqual(UNBOUNDED);
    }
  );

  it.each(['asinh(a0)', 'acosh(a0)', 'atanh(a0)', 'mod(a0, 3.0)'])(
    'leaves %s unbounded: its formula cancels and Vulkan gives no bound',
    (call) => {
      expect(callClassTolerance(probe(call))).toEqual(UNBOUNDED);
    }
  );

  it.each(['inverse(mat2(a0))', 'determinant(mat3(a0))'])('leaves %s unbounded', (call) => {
    expect(callClassTolerance(probe(call))).toEqual(UNBOUNDED);
  });

  it.each([
    ['exp(a0)', 259],
    ['exp2(a0)', 259],
    ['pow(a0, a0)', 748],
    ['cosh(a0)', 181],
    ['sinh(a0)', 181],
    ['tanh(a0)', 365],
    ['atan(a0)', 4096],
    ['asin(a0)', 4096],
  ])('allows %s %d ULP, from the Vulkan table at the largest argument that stays finite', (call, ulps) => {
    expect(callClassTolerance(probe(call))).toEqual({ ...FLOAT_LANES, ulps });
  });

  it('takes the loosest class of the calls a program makes', () => {
    expect(callClassTolerance(probe('exp(a0) + atan(a0)')).ulps).toBe(4096);
  });

  it('counts a call inside the argument of another class', () => {
    expect(callClassTolerance(probe('exp(sin(a0))'))).toEqual(UNBOUNDED);
  });
});

describe('hasFloatLanes', () => {
  it.each(['float probe(float a0) { return a0; }', 'mat2 probe(mat2 a0) { return a0; }'])(
    'holds for a float result: %s',
    (source) => {
      expect(hasFloatLanes(source)).toBe(true);
    }
  );

  it('holds for the bits of a float', () => {
    expect(hasFloatLanes('ivec4 probe(vec4 a0) { return floatBitsToInt(mod(a0, 2.0)); }')).toBe(true);
  });

  it.each(['ivec4 probe(vec4 a0) { return ivec4(a0); }', 'ivec3 probe(ivec3 a0) { return a0 |= 3; }'])(
    'fails for an integer result: %s',
    (source) => {
      expect(hasFloatLanes(source)).toBe(false);
    }
  );
});
