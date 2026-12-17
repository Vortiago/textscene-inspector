import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { webgl2Plan } from './webgl2/webgl2Plan.js';

/** The steps every compile stage spends, counted here in place of the budget, which never refuses. */
const work = vi.hoisted(() => ({ steps: 0 }));

vi.mock('../language/compileWork.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../language/compileWork.js')>()),
  spendCompileWork: (steps: number) => {
    work.steps += steps;
  },
}));

beforeEach(() => {
  work.steps = 0;
});

const compiled = (declarations: readonly string[], body = '') =>
  compileComputeStage({
    path: 'declarations.glsl',
    text: `#version 450\nlayout(local_size_x = 1) in;\n${declarations.join('\n')}\nvoid main() {\n${body}\n}\n`,
  });

const numbered = (count: number, declaration: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => declaration(index + 1));

/** A stage of `count` declarations of one kind, and the body that uses them. */
type StageOf = (count: number) => readonly [readonly string[], string?];

const resources: StageOf = (count) => [
  numbered(count, (index) => `layout(set = 0, binding = ${index}) uniform sampler s${index};`),
];
const overloads: StageOf = (count) => [numbered(count, (index) => `void f(float a[${index}]);`)];
const overloadCalls: StageOf = (count) => [
  [...overloads(count)[0], `void f(float a[${count}]) {}`],
  `float x[${count}];\n${'f(x);\n'.repeat(count)}`,
];
const constants: StageOf = (count) => [
  numbered(count, (index) => `layout(constant_id = ${index}) const int c${index} = 1;`),
];
const macroParameters: StageOf = (count) => {
  const parameters = numbered(count, (index) => `p${index}`);
  const macro = `#define LIST(${parameters.join(', ')}) ${parameters.join(', ')}`;
  const values = parameters.map(() => '1.0').join(', ');
  return [[macro], `float values[] = float[](LIST(${values}));`];
};

/** The steps a compile of `stageOf(count)` spends. */
function stepsOf(stageOf: StageOf, count: number): number {
  work.steps = 0;
  const [declarations, body] = stageOf(count);
  expect(compiled(declarations, body).program).toBeDefined();
  return work.steps;
}

/** Twice the declarations take at most this many times the steps: 2 for linear work, 4 for quadratic. */
const LINEAR_RATIO_AT_MOST = 2.2;

describe('a large stage compiles in a time that grows with its size', () => {
  it.each([
    ['many resources', resources, 30000],
    ['many overloads of one function', overloads, 20000],
    ['many calls of the last of many overloads', overloadCalls, 12000],
    ['many specialisation constants', constants, 64000],
    ['a macro of many parameters', macroParameters, 100000],
  ])('of %s', (_, stageOf, count) => {
    expect(compiled(...stageOf(count)).program).toBeDefined();
  });
});

describe('a stage of twice the declarations spends twice the compile work', () => {
  it.each([
    ['resources', resources],
    ['overloads of one function', overloads],
    ['calls of the last of many overloads', overloadCalls],
    ['specialisation constants', constants],
    ['macro parameters', macroParameters],
  ])('of %s', (_, stageOf) => {
    expect(stepsOf(stageOf, 4000) / stepsOf(stageOf, 2000)).toBeLessThan(LINEAR_RATIO_AT_MOST);
  });
});

/** The steps the WebGL2 plan spends on a scattering switch of `count` labels that fall through. */
function planStepsOf(count: number): number {
  const labels = `${numbered(count, (index) => `case ${index}u:`).join('\n')}\nbreak;`;
  const { program, refusal } = compileComputeStage({
    path: 'switch.glsl',
    text: `#version 450\nlayout(local_size_x = 8) in;\nlayout(set = 0, binding = 0, rgba16f) uniform restrict writeonly image2D image;\nvoid main() {\nuint m = gl_GlobalInvocationID.x;\nswitch (m) {\n${labels}\n}\nimageStore(image, ivec2(m, 0) * 2, vec4(1.0));\n}\n`,
  });
  if (!program) throw new Error(refusal.message);
  work.steps = 0;
  expect(webgl2Plan(program)).toEqual({ reason: 'a scatter pass, which the WebGL2 path does not read back' });
  return work.steps;
}

describe('a WebGL2 plan of a switch of twice the falling labels', () => {
  it('spends twice the planning work', () => {
    expect(planStepsOf(2000) / planStepsOf(1000)).toBeLessThan(LINEAR_RATIO_AT_MOST);
  });
});

/** The steps the WebGL2 plan spends on `calls` calls of a helper that loads `images` images. */
function mergeStepsOf(images: number, calls: number): number {
  const declarations = numbered(
    images,
    (index) => `layout(set = 0, binding = ${index}, r32f) uniform image2D i${index};`
  );
  const loads = numbered(images, (index) => `imageLoad(i${index}, ivec2(0)).x`).join(' + ');
  const { program, refusal } = compileComputeStage({
    path: 'merges.glsl',
    text: `#version 450\nlayout(local_size_x = 1) in;\n${declarations.join('\n')}\nfloat h() { return ${loads}; }\nvoid main() {\nfloat x = 0.0;\n${'x += h();\n'.repeat(calls)}imageStore(i1, ivec2(0), vec4(x));\n}\n`,
  });
  if (!program) throw new Error(refusal.message);
  work.steps = 0;
  webgl2Plan(program);
  return work.steps;
}

describe('a WebGL2 plan of many calls of a helper that loads many images', () => {
  it('spends a step for each image each call merges', () => {
    expect(mergeStepsOf(200, 400) - mergeStepsOf(200, 200)).toBeGreaterThanOrEqual(200 * 200);
  });
});

describe('a raw stage', () => {
  it('refuses more characters than a stage may hold before it scans them', () => {
    const text = `void main() {}\n//${'x'.repeat(4 * 1024 * 1024)}`;
    expect(compileComputeStage({ path: 'long.glsl', text }).refusal?.message).toMatch(
      /expected at most 4194304 characters/
    );
  });
});
