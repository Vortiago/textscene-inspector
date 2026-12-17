import { describe, expect, it } from 'vitest';
import { compileCompute, compileComputeStage } from './compileCompute.js';

const STAGE = `#version 450
layout(local_size_x = 4) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { result.values[gl_GlobalInvocationID.x] = 1u; }
`;

describe('compileComputeStage', () => {
  it('compiles a stage into a program that names its path and workgroup', () => {
    const { program, refusal } = compileComputeStage({ path: 'stage.glsl', text: STAGE });
    expect(refusal).toBeUndefined();
    expect(program?.path).toBe('stage.glsl');
    expect(program?.workgroup.map(({ size }) => size)).toEqual([4, 1, 1]);
  });

  it('refuses text glslang does not read, at its place in the stage', () => {
    const text = STAGE.replace('= 1u', '= undeclared');
    const { program, refusal } = compileComputeStage({ path: 'stage.glsl', text });
    expect(program).toBeUndefined();
    expect(refusal).toMatchObject({
      kind: 'compile error',
      position: { file: 'stage.glsl', line: 4 },
      stageLine: 4,
    });
  });

  it('refuses an empty stage', () => {
    expect(compileComputeStage({ path: 'stage.glsl', text: '' }).refusal).toBeDefined();
  });

  it('refuses a stage past the most characters it may hold', () => {
    const text = `${STAGE}//${'x'.repeat(4 * 1024 * 1024)}`;
    expect(compileComputeStage({ path: 'stage.glsl', text }).refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('this stage: expected at most 4194304 characters'),
    });
  });
});

describe('compileCompute', () => {
  const FILE = `#[compute]\n${STAGE}`;

  it('compiles the compute section of a file', () => {
    const { program } = compileCompute({ path: 'res://file.glsl', text: FILE });
    expect(program?.resources.map(({ name }) => name)).toEqual(['result']);
  });

  it('refuses a file with no compute section as a file error', () => {
    const { refusal } = compileCompute({ path: 'res://file.glsl', text: '#[vertex]\nvoid main() {}\n' });
    expect(refusal).toMatchObject({
      kind: 'file error',
      message: 'expected a #[compute] section, found vertex',
    });
  });

  it('refuses text before any section', () => {
    const { refusal } = compileCompute({ path: 'res://file.glsl', text: `stray\n${FILE}` });
    expect(refusal?.message).toBe('Text was found that does not belong to a valid section: stray');
  });

  it('keeps the file line of a stage error and counts the stage line from the section', () => {
    const { refusal } = compileCompute({ path: 'res://file.glsl', text: FILE.replace('= 1u', '= nope') });
    expect(refusal).toMatchObject({ position: { line: 5 }, stageLine: 4 });
  });

  it('refuses a file of more lines than the compile work budget splits', () => {
    const { refusal } = compileCompute({
      path: 'res://file.glsl',
      text: `#[compute]\n${'\n'.repeat(100_000)}${STAGE}`,
    });
    expect(refusal?.message).toContain('compile work: expected at most 1048576 steps');
  });

  it('refuses a stage of more lines than the compile work budget splits', () => {
    const { refusal } = compileComputeStage({ path: 'stage.glsl', text: `${'\n'.repeat(100_000)}${STAGE}` });
    expect(refusal?.message).toContain('compile work: expected at most 1048576 steps');
  });

  it('compiles the version the caller names, with its defines', () => {
    const text = `#[versions]\nwide = "#define SIZE 8";\n#[compute]\n#version 450\nVERSION_DEFINES\nlayout(local_size_x = SIZE) in;\nvoid main() {}\n`;
    const { program } = compileCompute({ path: 'res://file.glsl', text, version: 'wide' });
    expect(program?.workgroup[0].size).toBe(8);
  });
});

describe('an expression past the deepest tree the port walks', () => {
  const stageOf = (body: string) =>
    `#version 450\nlayout(local_size_x = 1) in;\nvoid main() {\n  float x = 1.0;\n  ${body};\n}\n`;
  const DEPTH_REFUSAL = 'the expression nests deeper than 256 levels, which the port does not run';

  it('is refused for a chain of operators', () => {
    const chain = Array.from({ length: 300 }, () => 'x').join(' + ');
    const { refusal } = compileComputeStage({ path: 'deep.glsl', text: stageOf(`x = ${chain}`) });
    expect(refusal?.message).toContain(DEPTH_REFUSAL);
  });

  it('is refused for nested brackets', () => {
    const { refusal } = compileComputeStage({
      path: 'deep.glsl',
      text: stageOf(`x = ${'('.repeat(300)}x${')'.repeat(300)}`),
    });
    expect(refusal?.message).toContain(DEPTH_REFUSAL);
  });

  it('is refused for a chain of assignments', () => {
    const { refusal } = compileComputeStage({ path: 'deep.glsl', text: stageOf('x = '.repeat(300) + 'x') });
    expect(refusal?.message).toContain(DEPTH_REFUSAL);
  });

  it('is refused for a chain of signs', () => {
    const { refusal } = compileComputeStage({
      path: 'deep.glsl',
      text: stageOf(`x = ${'- '.repeat(20_000)}x`),
    });
    expect(refusal?.message).toContain(DEPTH_REFUSAL);
  });

  it('compiles a chain within the depth', () => {
    const chain = Array.from({ length: 200 }, () => 'x').join(' + ');
    expect(compileComputeStage({ path: 'deep.glsl', text: stageOf(`x = ${chain}`) }).program).toBeDefined();
  });
});

describe('a stage of a long path', () => {
  it('is refused, as a worker copies the path once per source position', () => {
    const path = `res://${'a'.repeat(300)}.glsl`;
    const { refusal } = compileComputeStage({ path, text: '#version 450\nvoid main() {}\n' });
    expect(refusal?.message).toContain(`expected a path of at most 260 characters, found ${path.length}`);
  });
});
