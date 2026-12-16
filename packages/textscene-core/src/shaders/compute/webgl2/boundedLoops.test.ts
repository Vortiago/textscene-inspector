import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { DRAW_TRIPS_AT_MOST, mainWork, unboundedLoopOf } from './boundedLoops.js';

function programOf(body: string, helpers = '') {
  const text = `#version 450\nlayout(local_size_x = 8) in;\n${helpers}void main() {\n${body}\n}\n`;
  const { program, refusal } = compileComputeStage({ path: 'loops.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('unboundedLoopOf', () => {
  it('gives nothing for a program with no loop', () => {
    expect(unboundedLoopOf(programOf('float x = 1.0;'))).toBeUndefined();
  });

  it('gives nothing for a for loop a constant bounds', () => {
    expect(unboundedLoopOf(programOf('for (int i = 0; i < 100; i++) {}'))).toBeUndefined();
  });

  it('names a while loop, which no counter bounds', () => {
    const loop = unboundedLoopOf(programOf('float x = 1.0;\nwhile (x < 10.0) { x += 1.0; }'));
    expect(loop).toMatchObject({ flow: 'FLOW_OP_WHILE', position: { line: 5 } });
  });

  it('names a for loop whose bound is not a constant', () => {
    const loop = unboundedLoopOf(
      programOf('int n = int(gl_GlobalInvocationID.x);\nfor (int i = 0; i < n; i++) {}')
    );
    expect(loop?.flow).toBe('FLOW_OP_FOR');
  });

  it('names a for loop whose body writes the counter', () => {
    expect(unboundedLoopOf(programOf('for (int i = 0; i < 4; i++) { i = 0; }'))).toBeDefined();
  });

  it('names a for loop whose counter steps away from its bound', () => {
    expect(unboundedLoopOf(programOf('for (int i = 0; i < 4; i--) {}'))).toBeDefined();
  });

  it('names a for loop whose float counter may round to no step', () => {
    expect(unboundedLoopOf(programOf('for (float f = 0.0; f < 4.0; f += 1.0) {}'))).toBeDefined();
  });

  it('names a for loop whose counter would wrap past the end of its type', () => {
    expect(unboundedLoopOf(programOf('for (int i = 0; i <= 2147483647; i++) {}'))).toBeDefined();
  });

  it('takes a loop of exactly the most trips', () => {
    const body = `for (int i = 0; i < ${DRAW_TRIPS_AT_MOST}; i++) {}`;
    expect(unboundedLoopOf(programOf(body))).toBeUndefined();
  });

  it('names a loop of one trip more than the most', () => {
    const body = `for (int i = 0; i < ${DRAW_TRIPS_AT_MOST + 1}; i++) {}`;
    expect(unboundedLoopOf(programOf(body))).toBeDefined();
  });

  it('multiplies the trips of nested loops', () => {
    const body = 'for (int i = 0; i < 300; i++) { for (int j = 0; j < 300; j++) {} }';
    expect(unboundedLoopOf(programOf(body))).toBeDefined();
  });

  it('adds the trips of a function a loop calls', () => {
    const helper = 'void spin() { for (int j = 0; j < 300; j++) {} }\n';
    const body = 'for (int i = 0; i < 300; i++) { spin(); }';
    expect(unboundedLoopOf(programOf(body, helper))).toBeDefined();
  });

  it('names the loop of a function that main never calls', () => {
    const helper = 'void unused() { while (true) {} }\n';
    expect(unboundedLoopOf(programOf('float x = 1.0;', helper))).toBeDefined();
  });
});

describe('mainWork', () => {
  it('counts each statement and the parts of its expression', () => {
    expect(mainWork(programOf('float x = 1.0;'))).toBe(2);
  });

  it('counts no work for an empty main', () => {
    expect(mainWork(programOf(''))).toBe(0);
  });

  it('multiplies the work of a loop body by its trips', () => {
    expect(mainWork(programOf('for (int i = 0; i < 10; i++) {}'))).toBe(110);
  });

  it('counts a counted down loop by its trips', () => {
    expect(mainWork(programOf('for (int i = 9; i >= 0; i--) {}'))).toBe(
      mainWork(programOf('for (int i = 0; i < 10; i++) {}'))
    );
  });

  it('adds the work of a function main calls', () => {
    const helper = 'void work() { float y = 2.0; }\n';
    expect(mainWork(programOf('work();', helper))).toBeGreaterThan(mainWork(programOf('')));
  });
});
