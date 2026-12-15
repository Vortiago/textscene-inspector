import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

describe('the length of a fixed array in a buffer', () => {
  it('is a constant that evaluates no index of its owner', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { uint a[2][3]; int v[2]; } r;
void main() {
  int i = 0;
  r.v[0] = r.a[i++].length();
  r.v[1] = i;
}
`;
    const { program, refusal } = compileComputeStage({ path: 'length.glsl', text });
    if (!program) throw new Error(refusal.message);
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(32) }],
    });
    expect([...new Int32Array((bindings[0] as { buffer: ArrayBuffer }).buffer, 24, 2)]).toEqual([3, 0]);
  });
});
