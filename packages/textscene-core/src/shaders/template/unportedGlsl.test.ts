import { describe, expect, it } from 'vitest';
import { instruction, keywordInstruction, overloadInstructions } from '../language/instructions.js';
import { UNPORTED_NAMES, unportedRefusal } from './unportedGlsl.js';

describe('the names glslang accepts that the port does not run', () => {
  it.each(UNPORTED_NAMES)('%s has no row in the built-in table', (name) => {
    expect([instruction(name), keywordInstruction(name), ...overloadInstructions(name)]).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('refuses a name with the feature it belongs to', () => {
    expect(unportedRefusal('double')).toBe(
      'double is part of double precision floats, which the port does not run'
    );
  });
});
