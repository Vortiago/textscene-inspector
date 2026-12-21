import { describe, expect, it } from 'vitest';
import { callQualifiers, writtenArguments } from './outArguments.js';

describe('callQualifiers', () => {
  it('keeps const inputs aligned with the parameters that follow them', () => {
    expect(
      callQualifiers([{ qualifier: 'inout' }, { qualifier: 'in', isConst: true }, { qualifier: 'in' }])
    ).toEqual({ qualifiers: ['inout', 'in', 'in'], constInputs: [false, true, false] });
  });

  it('omits the flags for a call without const inputs', () => {
    expect(callQualifiers([{ qualifier: 'in' }, { qualifier: 'out' }])).toEqual({
      qualifiers: ['in', 'out'],
    });
    expect(callQualifiers([])).toEqual({ qualifiers: [] });
  });
});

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
