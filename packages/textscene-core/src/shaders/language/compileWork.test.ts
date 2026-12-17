import { describe, expect, it } from 'vitest';
import {
  CompileWorkError,
  lineCountOf,
  spendCompileWork,
  spendLinesOf,
  withCompileWork,
} from './compileWork.js';

/** The steps a compile may take, as compileWork.ts sets them. */
const STEPS_AT_MOST = 1_048_576;

const AT = { file: 'work.glsl', line: 3, column: 1 };

describe('the compile work budget', () => {
  it('refuses the step past the budget, at its place', () => {
    const spend = () =>
      withCompileWork(() => {
        spendCompileWork(STEPS_AT_MOST, AT);
        spendCompileWork(1, AT);
      });
    expect(spend).toThrow(CompileWorkError);
    expect(spend).toThrow(`work.glsl:3:1: compile work: expected at most ${STEPS_AT_MOST} steps`);
  });

  it('counts a run inside another against the outer budget', () => {
    const spend = () =>
      withCompileWork(() => {
        spendCompileWork(STEPS_AT_MOST, AT);
        withCompileWork(() => spendCompileWork(1, AT));
      });
    expect(spend).toThrow(CompileWorkError);
  });

  it('starts each run at zero', () => {
    withCompileWork(() => spendCompileWork(STEPS_AT_MOST, AT));
    expect(() => withCompileWork(() => spendCompileWork(STEPS_AT_MOST, AT))).not.toThrow();
  });

  it('counts nothing outside a run', () => {
    expect(() => spendCompileWork(STEPS_AT_MOST + 1, AT)).not.toThrow();
  });
});

describe('lineCountOf', () => {
  it.each([
    ['', 1],
    ['one line', 1],
    ['a\nb', 2],
    ['a\n', 2],
    ['\n\n', 3],
  ])('counts the lines of %j as %d', (text, lines) => {
    expect(lineCountOf(text)).toBe(lines);
  });
});

describe('spendLinesOf', () => {
  it('spends 16 steps for each line, as a split builds a string and a stage line for each', () => {
    const spend = (text: string) =>
      withCompileWork(() => {
        spendCompileWork(STEPS_AT_MOST - 2 * 16, AT);
        spendLinesOf(text, AT);
      });
    expect(() => spend('a\nb')).not.toThrow();
    expect(() => spend('a\nb\nc')).toThrow(CompileWorkError);
  });

  it('counts nothing outside a run', () => {
    expect(() => spendLinesOf('\n'.repeat(STEPS_AT_MOST), AT)).not.toThrow();
  });
});
