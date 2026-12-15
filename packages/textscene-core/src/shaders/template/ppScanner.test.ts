import { describe, expect, it } from 'vitest';
import { CompileWorkError, withCompileWork } from '../language/compileWork.js';
import { scanLines } from './ppScanner.js';

/** The steps a compile may take, as compileWork.ts sets them. */
const STEPS_AT_MOST = 1_048_576;

describe('scanLines', () => {
  it('draws each token from the compile work, so a line of more tokens than the budget is refused', () => {
    const lines = [{ text: ';'.repeat(STEPS_AT_MOST + 1), file: 'tokens.glsl', line: 1 }];
    expect(() => withCompileWork(() => scanLines(lines))).toThrow(CompileWorkError);
  });
});
