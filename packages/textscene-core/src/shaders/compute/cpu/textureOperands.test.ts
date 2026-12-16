import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `statement` once over a 2x1 float texture of the values 1 and 2; `i` and `texel` are its outputs. */
function run(statement: string) {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D source;
layout(set = 1, binding = 0, std430) buffer Results { float values[4]; } result;
void main() {
  int i = 0;
  vec4 texel = vec4(0.0);
  ${statement}
  result.values[0] = float(i);
  result.values[1] = texel.r;
}
`;
  const { program, refusal } = compileComputeStage({ path: 'textureOperands.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings, invalidAccesses } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      {
        set: 0,
        binding: 0,
        image: {
          width: 2,
          height: 1,
          format: 'DATA_FORMAT_R32_SFLOAT',
          bytes: new Float32Array([1, 2]).buffer,
        },
      },
      { set: 1, binding: 0, buffer: new ArrayBuffer(16) },
    ],
  });
  return { values: [...new Float32Array(bindings[1]!.buffer!)], invalidAccesses };
}

describe('the operands of a texture call', () => {
  it.each([
    ['the lod of textureSize', 'ivec2 size = textureSize(source, i++);'],
    ['the lod of textureLod', 'texel = textureLod(source, vec2(0.25, 0.5), float(i++));'],
    [
      'the lod of textureLodOffset',
      'texel = textureLodOffset(source, vec2(0.25, 0.5), float(i++), ivec2(0));',
    ],
    ['the bias of texture', 'texel = texture(source, vec2(0.25, 0.5), float(i++));'],
    ['the component of textureGather', 'texel = textureGather(source, vec2(0.25, 0.5), i++);'],
    ['the lod of texelFetch', 'texel = texelFetch(source, ivec2(0, 0), i++);'],
  ])('evaluates %s once', (_name, statement) => {
    expect(run(statement).values[0]).toBe(1);
  });
});

describe('texelFetch of a level', () => {
  it.each([
    ['a level above 0', 1],
    ['a negative level', -1],
  ])('reads zero and counts an access for %s', (_name, level) => {
    const { values, invalidAccesses } = run(`texel = texelFetch(source, ivec2(0, 0), ${level});`);
    expect([values[1], invalidAccesses]).toEqual([0, 1]);
  });

  it('reads the texel of level 0', () => {
    expect(run('texel = texelFetch(source, ivec2(1, 0), 0);').values[1]).toBe(2);
  });
});

describe('textureSize of an array element', () => {
  it('reads the size of the element chosen before its lod runs', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D textures[2];
layout(set = 1, binding = 0, std430) buffer Results { int width; } result;
void main() {
  int i = 0;
  result.width = textureSize(textures[i], i++ * 0).x;
}
`;
    const { program, refusal } = compileComputeStage({ path: 'textureSizeElement.glsl', text });
    if (!program) throw new Error(refusal.message);
    const ofWidth = (width: number) => ({
      width,
      height: 1,
      format: 'DATA_FORMAT_R32_SFLOAT' as const,
      bytes: new Float32Array(width).buffer,
    });
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [
        { set: 0, binding: 0, images: [ofWidth(1), ofWidth(2)] },
        { set: 1, binding: 0, buffer: new ArrayBuffer(4) },
      ],
    });
    expect(new Int32Array(bindings[1]!.buffer!)[0]).toBe(1);
  });
});
