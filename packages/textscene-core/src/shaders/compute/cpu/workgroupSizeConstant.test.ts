import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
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

describe('an array sized by gl_WorkGroupSize', () => {
  it('takes the lanes of the declared workgroup size', () => {
    const text = `#version 450
layout(local_size_x = 3) in;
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
    });
    expect(new Float32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)[0]).toBe(3);
  });
});
