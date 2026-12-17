import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` once with `read(sampler2D t)` declared over two 1x1 textures of 3 and 5. */
function run(body: string) {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D textures[2];
layout(set = 1, binding = 0, std430) buffer Results { float values[1]; } result;
float read(sampler2D t) { return texelFetch(t, ivec2(0), 0).r; }
float forward(sampler2D t) { return read(t); }
void main() {
  ${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'opaqueArrayElements.glsl', text });
  if (!program) throw new Error(refusal.message);
  const texel = (value: number) => ({
    width: 1,
    height: 1,
    format: 'DATA_FORMAT_R32_SFLOAT' as const,
    bytes: new Float32Array([value]).buffer,
  });
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, images: [texel(3), texel(5)] },
      { set: 1, binding: 0, buffer: new ArrayBuffer(4) },
    ],
  });
  return new Float32Array(bindings[1]!.buffer!)[0];
}

describe('an element of a texture array passed to a function', () => {
  it('reads the element a constant index selects', () => {
    expect(run('result.values[0] = read(textures[0]) * 10.0 + read(textures[1]);')).toBe(35);
  });

  it('reads the element a variable index selects', () => {
    expect(run('int i = 1; result.values[0] = read(textures[i]);')).toBe(5);
  });

  it('keeps the element through a function that passes it on', () => {
    expect(run('result.values[0] = forward(textures[1]);')).toBe(5);
  });
});
