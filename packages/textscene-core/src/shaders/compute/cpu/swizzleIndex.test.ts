import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an index into a swizzle of several lanes', () => {
  it('writes the one lane of a buffer vector the index names', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Block { vec4 v; } b;
void main() {
  int i = 0;
  b.v.yx[i] = 8.0;
}
`;
    const { program, refusal } = compileComputeStage({ path: 'swizzleIndex.glsl', text });
    if (!program) throw new Error(refusal.message);
    const { bindings, invalidAccesses } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new Float32Array([1, 2, 3, 4]).buffer }],
    });
    expect([...new Float32Array(bindings[0]!.buffer!)]).toEqual([1, 8, 3, 4]);
    expect(invalidAccesses).toBe(0);
  });

  it('writes the one lane of a local vector the index names', () => {
    const values = floatResultsOf(`void main() {
  vec4 v = vec4(1.0, 2.0, 3.0, 4.0);
  int i = 1;
  v.yx[i] = 8.0;
  result.values[0] = v.x;
  result.values[1] = v.y;
}`);
    expect(values.slice(0, 2)).toEqual([8, 2]);
  });
});
