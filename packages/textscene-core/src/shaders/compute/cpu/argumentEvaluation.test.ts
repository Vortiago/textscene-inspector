import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` once with a 2x2 r32f image, an r32ui image and a texture, and returns `result.values[0]`. */
function firstOf(body: string): number {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform image2D img;
layout(set = 0, binding = 1, r32ui) uniform uimage2D counts;
layout(set = 0, binding = 2) uniform texture2D tex;
layout(set = 0, binding = 3) uniform sampler smp;
layout(set = 1, binding = 0, std430) buffer Results { uint values[2]; } result;
void main() {
  int i = 0;
${body}
  result.values[0] = uint(i);
}
`;
  const { program, refusal } = compileComputeStage({ path: 'arguments.glsl', text });
  if (!program) throw new Error(refusal.message);
  const image = (format: string) => ({ width: 2, height: 2, format, bytes: new ArrayBuffer(16) });
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, image: image('DATA_FORMAT_R32_SFLOAT') },
      { set: 0, binding: 1, image: image('DATA_FORMAT_R32_UINT') },
      { set: 0, binding: 2, image: image('DATA_FORMAT_R32_SFLOAT') },
      { set: 0, binding: 3, sampler: { filter: 'nearest', repeat: 'clamp' } },
      { set: 1, binding: 0, buffer: new ArrayBuffer(8) },
    ],
  });
  return new Uint32Array(bindings[4]!.buffer!)[0]!;
}

describe('an image or texture call that reads zero or writes nothing', () => {
  it('evaluates the data of an imageStore outside the image', () => {
    expect(firstOf('imageStore(img, ivec2(-1), vec4(float(i++)));')).toBe(1);
  });

  it('evaluates the value of an imageAtomicAdd outside the image', () => {
    expect(firstOf('imageAtomicAdd(counts, ivec2(-1), uint(i++));')).toBe(1);
  });

  it('evaluates the coordinate of a texelFetch at a level above zero', () => {
    expect(firstOf('vec4 t = texelFetch(sampler2D(tex, smp), ivec2(i++, 0), 1);')).toBe(1);
  });
});
