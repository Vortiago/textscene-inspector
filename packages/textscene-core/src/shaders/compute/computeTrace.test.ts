import { describe, expect, it, vi } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { ComputeRunner } from './computeRunner.js';
import { dispatchCompute } from './dispatchCompute.js';
import type { ComputeDispatch } from './dispatchTypes.js';
import type { ComputeGpu } from './webgl2/webgl2Compute.js';

const BRANCHY = `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() {
  uint id = gl_GlobalInvocationID.x;
  if (id == 3u) {
    result.values[id] = 30u;
  } else {
    result.values[id] = id;
  }
}
`;

function program() {
  const { program, refusal } = compileComputeStage({ path: 'branchy.glsl', text: BRANCHY });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatchOf = (trace?: ComputeDispatch['trace']): ComputeDispatch => ({
  groups: [2, 1, 1],
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(16) }],
  ...(trace ? { trace } : {}),
});

const linesOf = (trace: readonly { position: { line: number } }[] | undefined) =>
  trace?.map((entry) => entry.position.line);

describe('compute trace', () => {
  it('lists the statements one invocation runs, by workgroup and lane, with the values it computes', () => {
    const { trace } = dispatchCompute(program(), dispatchOf({ group: [1, 0, 0], lane: 1 }));
    expect(linesOf(trace)).toEqual([5, 6, 7]);
    expect(trace?.[0]?.value).toBe(3);
    expect(trace?.[2]?.value).toBe(30);
  });

  it('follows the other branch for another lane', () => {
    const { trace } = dispatchCompute(program(), dispatchOf({ group: [1, 0, 0], lane: 0 }));
    expect(linesOf(trace)).toEqual([5, 6, 9]);
  });

  it('records nothing for a dispatch that asks for no trace', () => {
    expect(dispatchCompute(program(), dispatchOf()).trace).toBeUndefined();
  });

  it('runs a traced dispatch on the CPU even where the GPU path runs the program', async () => {
    const gpu: ComputeGpu = { reasonAgainst: () => undefined, run: vi.fn() };
    const result = await new ComputeRunner({ gpu }).dispatch(
      program(),
      dispatchOf({ group: [0, 0, 0], lane: 1 })
    );
    expect(gpu.run).not.toHaveBeenCalled();
    expect(result.reason).toMatch(/a trace runs on the CPU/);
    expect(linesOf(result.trace)).toEqual([5, 6, 9]);
  });
});
