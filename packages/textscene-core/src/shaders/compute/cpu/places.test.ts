import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` in one invocation and returns the four uints it writes to `result.values`. */
function resultsOf(body: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[4]; } result;
layout(set = 0, binding = 1, std430) buffer Vectors { uvec4 v; } vectors;
void main() {
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'places.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, buffer: new ArrayBuffer(16) },
      { set: 0, binding: 1, buffer: new Uint32Array([1, 2, 3, 4]).buffer },
    ],
  });
  return [...new Uint32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}

describe('a place inside an indexed owner', () => {
  it("evaluates the owner's index once for a write", () => {
    const values = resultsOf(`
  uvec2 pairs[2] = uvec2[2](uvec2(0u), uvec2(0u));
  int i = 0;
  pairs[i++][1] = 7u;
  result.values[0] = uint(i);
  result.values[1] = pairs[0].y;`);
    expect(values.slice(0, 2)).toEqual([1, 7]);
  });

  it("evaluates the owner's index once for a read", () => {
    const values = resultsOf(`
  uvec2 pairs[2] = uvec2[2](uvec2(3u, 4u), uvec2(5u, 6u));
  int i = 0;
  result.values[0] = pairs[i++][1];
  result.values[1] = uint(i);`);
    expect(values.slice(0, 2)).toEqual([4, 1]);
  });
});

describe('a swizzle of a swizzle of a buffer vector', () => {
  it('reads the lane of the inner swizzle that the outer names', () => {
    const values = resultsOf(`
  result.values[0] = vectors.v.zy.x;
  result.values[1] = vectors.v.wzy.z;`);
    expect(values.slice(0, 2)).toEqual([3, 2]);
  });

  it('writes the lane of the inner swizzle that the outer names', () => {
    const values = resultsOf(`
  vectors.v.zy.x = 9u;
  result.values[0] = vectors.v.z;
  result.values[1] = vectors.v.y;`);
    expect(values.slice(0, 2)).toEqual([9, 2]);
  });
});
