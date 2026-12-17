import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';

const TEXT = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform texture2D colours;
layout(set = 0, binding = 1) uniform sampler nearest;
layout(set = 0, binding = 2, std430) buffer Results { vec4 value; } result;
vec4 sampled(sampler2D source) { return textureLod(source, vec2(0.5), 0.0); }
void main() {
  result.value = sampled(sampler2D(colours, nearest));
}
`;

describe('a sampler constructor passed to a function', () => {
  it('is a compile error at the call, as glslang gives it', () => {
    const { refusal } = compileComputeStage({ path: 'constructed.glsl', text: TEXT });
    expect(refusal).toMatchObject({
      kind: 'compile error',
      message: expect.stringContaining('sampler constructor must appear at point of use'),
      position: { line: 8 },
    });
  });
});

describe('a constructed shadow sampler', () => {
  it('is refused as a declared shadow sampler is, since the CPU path makes no depth comparison', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform texture2D depth;
layout(set = 0, binding = 1) uniform sampler compare;
layout(set = 0, binding = 2, std430) buffer Results { float value; } result;
void main() {
  result.value = texture(sampler2DShadow(depth, compare), vec3(0.5, 0.5, 0.2));
}
`;
    const { refusal } = compileComputeStage({ path: 'shadow.glsl', text });
    expect(refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('found sampler2DShadow'),
      position: { line: 7 },
    });
  });
});

describe('a declared 1D array sampler', () => {
  it('is refused, so no texture call reads a layer from it', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler1DArray lines;
void main() {}
`;
    const { refusal } = compileComputeStage({ path: 'lines.glsl', text });
    expect(refusal).toMatchObject({
      kind: 'unsupported',
      message: expect.stringContaining('found sampler1DArray'),
    });
  });
});
