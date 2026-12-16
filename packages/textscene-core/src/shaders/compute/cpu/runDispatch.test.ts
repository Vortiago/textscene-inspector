import { describe, expect, it } from 'vitest';
import { CompiledProgram } from './compiledProgram.js';
import { harnessOf, RESULT_BUFFER, type CompilerHarness } from './compilerHarness.testkit.js';
import { StepLimitError, type RunState } from './frame.js';
import { runGroups } from './runDispatch.js';

/** A stage of `size` invocations a workgroup, which runs `body` once for each. */
const stageOf = (size: number, body: string, declarations = '') => `#version 450
layout(local_size_x = ${size}) in;
${RESULT_BUFFER}
${declarations}
void main() {
${body}
}
`;

/** The harness's run over `groupCount` workgroups, which `runGroups` runs the groups of. */
const runOver = (harness: CompilerHarness, groupCount: number[], rest: Partial<RunState> = {}): RunState => ({
  ...harness.frame.run,
  groupCount,
  ...rest,
});

const resultWords = (harness: CompilerHarness) => [...new Uint32Array(harness.bytesOf(0))];

describe('runGroups', () => {
  it('runs each workgroup of the range', () => {
    const harness = harnessOf(stageOf(1, 'result.values[gl_WorkGroupID.x] = gl_WorkGroupID.x + 1u;'));
    runGroups(harness.compiled, runOver(harness, [3, 1, 1]), { first: 0, end: 3 });
    expect(resultWords(harness).slice(0, 4)).toEqual([1, 2, 3, 0]);
  });

  it('runs only the workgroups from first up to end', () => {
    const harness = harnessOf(stageOf(1, 'result.values[gl_WorkGroupID.x] = 7u;'));
    runGroups(harness.compiled, runOver(harness, [4, 1, 1]), { first: 1, end: 3 });
    expect(resultWords(harness).slice(0, 4)).toEqual([0, 7, 7, 0]);
  });

  it('runs nothing for an empty range', () => {
    const harness = harnessOf(stageOf(1, 'result.values[0] = 7u;'));
    const run = runOver(harness, [1, 1, 1]);
    runGroups(harness.compiled, run, { first: 1, end: 1 });
    expect(resultWords(harness)[0]).toBe(0);
    expect(run.steps).toBe(0);
  });

  it('numbers the workgroups with x changing fastest', () => {
    const harness = harnessOf(
      stageOf(
        1,
        'result.values[gl_WorkGroupID.x + 2u * gl_WorkGroupID.y] = gl_WorkGroupID.x + 10u * gl_WorkGroupID.y + 1u;'
      )
    );
    runGroups(harness.compiled, runOver(harness, [2, 2, 1]), { first: 0, end: 4 });
    expect(resultWords(harness).slice(0, 4)).toEqual([1, 2, 11, 12]);
  });

  it('gives each invocation of a workgroup its local index and its global id', () => {
    const harness = harnessOf(
      stageOf(4, 'result.values[gl_GlobalInvocationID.x] = gl_LocalInvocationIndex + 1u;')
    );
    runGroups(harness.compiled, runOver(harness, [2, 1, 1]), { first: 0, end: 2 });
    expect(resultWords(harness)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
  });

  it('gives each workgroup its own shared memory', () => {
    const harness = harnessOf(
      stageOf(1, 'seen += 1u; result.values[gl_WorkGroupID.x] = seen;', 'shared uint seen;')
    );
    runGroups(harness.compiled, runOver(harness, [2, 1, 1]), { first: 0, end: 2 });
    expect(resultWords(harness).slice(0, 2)).toEqual([1, 1]);
  });

  it('makes the invocations of a workgroup wait at a barrier for one another', () => {
    const harness = harnessOf(
      stageOf(
        2,
        `uint lane = gl_LocalInvocationID.x;
lanes[lane] = lane + 10u;
barrier();
result.values[gl_GlobalInvocationID.x] = lanes[1u - lane];`,
        'shared uint lanes[2];'
      )
    );
    runGroups(harness.compiled, runOver(harness, [2, 1, 1]), { first: 0, end: 2 });
    expect(resultWords(harness).slice(0, 4)).toEqual([11, 10, 11, 10]);
  });

  it('counts the steps it runs', () => {
    const harness = harnessOf(stageOf(1, 'result.values[0] = 1u;'));
    const run = runOver(harness, [1, 1, 1]);
    runGroups(harness.compiled, run, { first: 0, end: 1 });
    expect(run.steps).toBeGreaterThan(0);
  });

  it('stops a run past its step limit', () => {
    const harness = harnessOf(stageOf(1, 'result.values[0] = 1u;'));
    const run = runOver(harness, [1, 1, 1], { stepLimit: 1 });
    expect(() => runGroups(harness.compiled, run, { first: 0, end: 1 })).toThrow(StepLimitError);
  });

  describe('a traced invocation', () => {
    const BODY = 'result.values[gl_WorkGroupID.x] = 7u;';

    it('fills the trace of the target workgroup alone', () => {
      const harness = harnessOf(stageOf(1, BODY));
      const traced = new CompiledProgram(harness.program, new Map(), true);
      const run = runOver(harness, [2, 1, 1], { traceTarget: { group: [1, 0, 0], lane: 0 } });
      runGroups(traced, run, { first: 0, end: 2 });
      expect(run.trace?.map((entry) => entry.value)).toEqual([7]);
    });

    it('fills the trace of the target lane alone', () => {
      const harness = harnessOf(
        stageOf(2, 'result.values[gl_LocalInvocationIndex] = gl_LocalInvocationIndex + 5u;')
      );
      const traced = new CompiledProgram(harness.program, new Map(), true);
      const run = runOver(harness, [1, 1, 1], { traceTarget: { group: [0, 0, 0], lane: 1 } });
      runGroups(traced, run, { first: 0, end: 1 });
      expect(run.trace?.map((entry) => entry.value)).toEqual([6]);
    });

    it('leaves the trace unset when the range misses the target workgroup', () => {
      const harness = harnessOf(stageOf(1, BODY));
      const traced = new CompiledProgram(harness.program, new Map(), true);
      const run = runOver(harness, [2, 1, 1], { traceTarget: { group: [1, 0, 0], lane: 0 } });
      runGroups(traced, run, { first: 0, end: 1 });
      expect(run.trace).toBeUndefined();
    });
  });
});
