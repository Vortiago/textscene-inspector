import { describe, expect, it } from 'vitest';
import { compileCompute, compileComputeStage } from './compileCompute.js';

/** The steps a compile may take, as `compileWork.ts` sets them. */
const STEPS_AT_MOST = 1_048_576;

const compiled = (declarations: readonly string[], body = '') =>
  compileComputeStage({
    path: 'declarations.glsl',
    text: `#version 450\nlayout(local_size_x = 1) in;\n${declarations.join('\n')}\nvoid main() {\n${body}\n}\n`,
  });

const numbered = (count: number, declaration: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => declaration(index + 1));

describe('a stage whose compile passes the compile work', () => {
  it('is refused, with the budget it passed', () => {
    const count = 2100;
    const types = numbered(count, (index) => `struct S${index} { float v; };\nvoid f(S${index} s) {}`);
    const calls = numbered(count, (index) => `f(S${index}(1.0));`).join('\n');
    const { refusal } = compiled(types, calls);
    expect(refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining(`compile work: expected at most ${STEPS_AT_MOST} steps`),
    });
  });

  it('is refused for a file of more lines than the budget, before its lines are read', () => {
    const text = `#[compute]\n${'\n'.repeat(STEPS_AT_MOST)}`;
    expect(compileCompute({ path: 'lines.glsl', text }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('compile work'),
    });
  });

  it('is refused for an include of more lines than the budget, before its lines are split', () => {
    const text = '#[compute]\n#include "lines.glsl"\n';
    const readInclude = () => '\n'.repeat(STEPS_AT_MOST);
    expect(compileCompute({ path: 'include.glsl', text, readInclude }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('compile work'),
    });
  });

  it('is refused for version defines whose lines pass the budget, before they are split', () => {
    const lines = 'VERSION_DEFINES\n'.repeat(64);
    const text = `#[versions]\nmany = "${'\\n'.repeat(STEPS_AT_MOST / 32)}";\n#[compute]\n${lines}`;
    expect(compileCompute({ path: 'versions.glsl', text, version: 'many' }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('compile work'),
    });
  });

  it('is refused for a raw stage of more lines than the budget', () => {
    const text = '\n'.repeat(STEPS_AT_MOST);
    expect(compileComputeStage({ path: 'lines.glsl', text }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('compile work'),
    });
  });
});
