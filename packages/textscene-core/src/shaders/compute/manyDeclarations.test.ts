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

describe('a large stage compiles in a time that grows with its size', () => {
  it('of many resources', () => {
    const samplers = numbered(
      30000,
      (index) => `layout(set = 0, binding = ${index}) uniform sampler s${index};`
    );
    expect(compiled(samplers).program?.resources).toHaveLength(30000);
  });

  it('of many overloads of one function', () => {
    const prototypes = numbered(20000, (index) => `void f(float a[${index}]);`);
    expect(compiled(prototypes).program).toBeDefined();
  });

  it('of many calls of the last of many overloads', () => {
    const count = 12000;
    const prototypes = numbered(count, (index) => `void f(float a[${index}]);`);
    const definition = `void f(float a[${count}]) {}`;
    const calls = `float x[${count}];\n${'f(x);\n'.repeat(count)}`;
    expect(compiled([...prototypes, definition], calls).program).toBeDefined();
  });

  it('of many specialisation constants', () => {
    const constants = numbered(64000, (index) => `layout(constant_id = ${index}) const int c${index} = 1;`);
    expect(compiled(constants).program?.specializationConstants).toHaveLength(64000);
  });

  it('of a macro of many parameters', () => {
    const parameters = numbered(100000, (index) => `p${index}`);
    const macro = `#define LIST(${parameters.join(', ')}) ${parameters.join(', ')}`;
    const values = parameters.map(() => '1.0').join(', ');
    const body = `float values[] = float[](LIST(${values}));`;
    expect(compiled([macro], body).program).toBeDefined();
  });
});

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

  it('is refused for a raw stage of more lines than the budget', () => {
    const text = '\n'.repeat(STEPS_AT_MOST);
    expect(compileComputeStage({ path: 'lines.glsl', text }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('compile work'),
    });
  });
});
