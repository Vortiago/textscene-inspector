import { describe, expect, it } from 'vitest';
import { defineWhile, Specialisation } from './specialisation.js';

describe('defineWhile', () => {
  const holding = (value: boolean) => new Map([['use_fog', new Specialisation('bool', value)]]);

  it('writes the define of a constant that is on', () => {
    expect(defineWhile(holding(true), 'use_fog', 'USE_FOG')).toBe('#define USE_FOG\n');
  });

  it('writes nothing for a constant that is off', () => {
    expect(defineWhile(holding(false), 'use_fog', 'USE_FOG')).toBe('');
  });

  it('writes nothing for a constant the template never declared (edge case)', () => {
    expect(defineWhile(new Map(), 'use_fog', 'USE_FOG')).toBe('');
  });
});
