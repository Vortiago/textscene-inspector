import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { invocationSteps, stepBudget } from './drawSteps.js';

function programOf(body: string) {
  const text = `#version 450\nlayout(local_size_x = 8) in;\nvoid main() {\n${body}}\n`;
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('invocationSteps', () => {
  it('counts an invocation, its statement and the part the statement holds', () => {
    expect(invocationSteps(programOf('  float x = 1.0;\n'))).toBe(3);
  });

  it('counts each part of a straight-line statement', () => {
    const chain = Array.from({ length: 2000 }, () => 'x').join(' + ');
    expect(invocationSteps(programOf(`  float x = 1.0;\n  x = ${chain};\n`))).toBeGreaterThan(2000);
  });

  it('multiplies the work of each pass of a bounded loop by its trips', () => {
    expect(invocationSteps(programOf('  for (int i = 0; i < 10; i++) {}\n'))).toBe(111);
  });
});

describe('stepBudget', () => {
  it('lets chunks draw while their steps stay within the limit', () => {
    const spend = stepBudget(100, 2);
    expect(() => [spend(25), spend(25)]).not.toThrow();
  });

  it('stops the run at the chunk whose steps pass the limit', () => {
    const spend = stepBudget(100, 2);
    spend(25);
    expect(() => spend(26)).toThrow(
      'the draws would run more than 100 steps: loop passes and statement parts'
    );
  });
});
