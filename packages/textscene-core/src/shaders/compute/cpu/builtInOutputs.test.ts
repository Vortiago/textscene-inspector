import { describe, expect, it } from 'vitest';
import { OUT_ARGUMENTS, writtenArguments } from '../../language/outArguments.js';
import { OUTPUT_BUILT_INS } from './builtInFunctions.js';

describe('the built-ins with out arguments', () => {
  it('are the built-ins whose arguments GLSL writes', () => {
    const written = Object.keys(OUT_ARGUMENTS).filter((name) => writtenArguments(name).length > 0);
    expect(Object.keys(OUTPUT_BUILT_INS).sort()).toEqual(written.sort());
  });
});
