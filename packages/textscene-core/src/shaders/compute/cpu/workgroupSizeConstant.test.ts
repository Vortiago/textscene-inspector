import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { ComputeDispatch } from '../dispatchTypes.js';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a const global that reads gl_WorkGroupSize', () => {
  it('takes the compiled workgroup size', () => {
    const values = floatResultsOf(`
const uint N = gl_WorkGroupSize.x;
void main() {
  result.values[0] = float(N);
}`);
    expect(values[0]).toBe(1);
  });
});

/** The length of `uint a[gl_WorkGroupSize.x]` in a stage of these `in` layouts. */
function sizedLengthOf(layouts: string, specialization?: ComputeDispatch['specialization']): number {
  const text = `#version 450
${layouts}
layout(set = 0, binding = 0, std430) buffer Results { float values[1]; } result;
void main() {
  uint a[gl_WorkGroupSize.x];
  if (gl_LocalInvocationIndex == 0u) result.values[0] = float(a.length());
}
`;
  const { program, refusal } = compileComputeStage({ path: 'sized.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(4) }],
    ...(specialization ? { specialization } : {}),
  });
  return new Float32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)[0]!;
}

describe('an array sized by gl_WorkGroupSize', () => {
  it('takes the lanes of the declared workgroup size', () => {
    expect(sizedLengthOf('layout(local_size_x = 3) in;')).toBe(3);
  });

  it('keeps a size an earlier layout declared', () => {
    expect(sizedLengthOf('layout(local_size_x = 2) in;\nlayout(local_size_y = 3) in;')).toBe(2);
  });

  it('takes the default size of an axis named by a specialisation id', () => {
    expect(sizedLengthOf('layout(local_size_x = 4, local_size_x_id = 0) in;')).toBe(4);
  });

  it('takes the size a dispatch gives an axis named by a specialisation id', () => {
    expect(sizedLengthOf('layout(local_size_x_id = 0) in;', [{ id: 0, value: 2 }])).toBe(2);
  });
});
