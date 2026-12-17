import { describe, expect, it } from 'vitest';
import { writtenArguments } from './outArguments.js';

describe('writtenArguments', () => {
  it.each([
    ['modf', [1]],
    ['frexp', [1]],
    ['uaddCarry', [2]],
    ['umulExtended', [2, 3]],
  ])('gives the arguments %s writes', (name, indexes) => {
    expect([...writtenArguments(name)]).toEqual(indexes);
  });

  it('leaves out the place GLSL only reads', () => {
    expect(writtenArguments('ldexp').size).toBe(0);
  });

  it('gives none for a built-in with no out argument', () => {
    expect(writtenArguments('sin').size).toBe(0);
  });
});
