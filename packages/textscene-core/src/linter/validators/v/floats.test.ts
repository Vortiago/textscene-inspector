import { describe, expect, it } from 'vitest';
import { v } from '../v.js';

const BELOW_ZERO_AS_A_DOUBLE = '-1e-46';

describe('the width of a float check', () => {
  it.each([
    ['float', v.float('x', { min: 0, enforced: 'x.cpp:1' })],
    ['nonNegativeFloat', v.nonNegativeFloat('x', { enforced: 'x.cpp:1' })],
  ])('%s compares at float32, and at the double that atWidth asks for', (_builder, validator) => {
    expect(validator('x', BELOW_ZERO_AS_A_DOUBLE, 1)).toBeNull();
    expect(validator.atWidth!('float64')('x', BELOW_ZERO_AS_A_DOUBLE, 1)).toBeAtTier('error');
  });

  it('positiveFloat refuses a number that float32 stores as 0', () => {
    const validator = v.positiveFloat('x', undefined, { enforced: 'x.cpp:1' });
    expect(validator('x', '1e-46', 1)).toBeAtTier('error');
    expect(validator.atWidth!('float64')('x', '1e-46', 1)).toBeNull();
  });

  it('radians takes the same angles at each width, and keeps its tags', () => {
    const validator = v.radians('x', { minDeg: 0, maxDeg: 180, hinted: 'x.cpp:1' });
    const asDouble = validator.atWidth!('float64');
    expect(asDouble('x', '3.1415927', 1)).toBeNull();
    expect(asDouble('x', '4', 1)).toBeAtTier('warning');
    expect([asDouble.accepts, asDouble.bounds]).toEqual([validator.accepts, validator.bounds]);
  });

  it('a finite guard refuses a number that only float32 stores as inf', () => {
    const validator = v.float('x', { finite: 'x.cpp:1' });
    expect(validator('x', '1e39', 1)).toBeAtTier('error');
    expect(validator.atWidth!('float64')('x', '1e39', 1)).toBeNull();
  });

  it.each(['float32', 'float64'] as const)('takes the spelling of its own ends at %s', (width) => {
    const validator = v.float('x', { min: 0.01, max: 0.7, hinted: 'x.cpp:1' }).atWidth!(width);
    expect(validator('x', '0.01', 1)).toBeNull();
    expect(validator('x', '0.7', 1)).toBeNull();
    expect(validator('x', '0.0099', 1)).toBeAtTier('warning');
  });
});
