import { describe, expect, it } from 'vitest';
import { FLOAT_LANES } from '../caseResources.mjs';
import { floatLaneTolerance, hasFloatLanes, integerLaneTolerance, UNBOUNDED } from './callClassTolerance.mjs';

describe('floatLaneTolerance', () => {
  it('keeps the float lane tolerance for a program that calls no class', () => {
    expect(floatLaneTolerance([])).toEqual(FLOAT_LANES);
  });

  it('leaves an unbounded call unbounded, and lets a NaN meet a number', () => {
    expect(floatLaneTolerance(['unbounded'])).toEqual(UNBOUNDED);
    expect(UNBOUNDED.nanAgainstNumber).toBe(true);
  });

  it.each([
    ['exp', 259],
    ['pow', 748],
    ['hyperbolic', 181],
    ['tanh', 365],
    ['arc', 4096],
  ])(
    'allows the %s class %d ULP, from the Vulkan table at the largest argument that stays finite',
    (callClass, ulps) => {
      expect(floatLaneTolerance([callClass])).toEqual({ ...FLOAT_LANES, ulps });
    }
  );

  it('takes the loosest class of the calls a program makes', () => {
    expect(floatLaneTolerance(['exp', 'arc']).ulps).toBe(4096);
  });
});

describe('integerLaneTolerance', () => {
  it('accepts any value of a lane that an unbounded call feeds', () => {
    expect(integerLaneTolerance(['exp', 'unbounded'])).toBe('unbounded');
  });

  it('keeps an integer lane exact when every call has a bound', () => {
    expect(integerLaneTolerance(['exp'])).toBeUndefined();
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
