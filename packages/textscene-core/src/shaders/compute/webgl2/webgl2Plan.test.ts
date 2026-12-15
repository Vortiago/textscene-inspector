import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { webgl2Plan } from './webgl2Plan.js';

function programOf(declarations: string, body: string) {
  const text = `#version 450\nlayout(local_size_x = 8, local_size_y = 8) in;\n${declarations}void main() {\n${body}}\n`;
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

const IMAGES = `layout(set = 0, binding = 0, rgba8) uniform restrict writeonly image2D dest;
layout(set = 0, binding = 1) uniform sampler2D source;
`;
const STORE = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(dest, texel, texelFetch(source, texel, 0) * 0.5);
`;

describe('webgl2Plan', () => {
  it('plans a program that stores each texel of a float image from a texture', () => {
    const plan = webgl2Plan(programOf(IMAGES, STORE));
    expect(plan).toMatchObject({ draws: [{ target: { kind: 'image', name: 'dest' } }] });
  });

  it('leaves a program with a storage buffer to the CPU path', () => {
    const buffer = 'layout(set = 0, binding = 2, std430) buffer Out { uint values[]; } result;\n';
    const plan = webgl2Plan(programOf(IMAGES + buffer, STORE + '  result.values[0] = 1u;\n'));
    expect(plan).toEqual({
      reason: 'result (set 0, binding 2) is a buffer, whose bytes only the CPU path lays out',
    });
  });

  it('leaves a program with an integer image to the CPU path', () => {
    const counts = 'layout(set = 0, binding = 2, r32ui) uniform uimage2D counts;\n';
    const plan = webgl2Plan(programOf(IMAGES + counts, STORE));
    expect(plan).toMatchObject({ reason: expect.stringContaining('DATA_FORMAT_R32_UINT') });
  });

  it('leaves a program that reads a multisample texture to the CPU path', () => {
    const declarations = IMAGES.replace('sampler2D source', 'sampler2DMS source');
    const plan = webgl2Plan(programOf(declarations, STORE.replace('texel, 0)', 'texel, 1)')));
    expect(plan).toEqual({
      reason: 'source (set 0, binding 1) is a sampler2DMS, which WebGL2 cannot read in a pass',
    });
  });

  it('leaves a program that reads a multisample array texture to the CPU path', () => {
    const declarations = IMAGES.replace('sampler2D source', 'sampler2DMSArray source');
    const body = '  imageStore(dest, ivec2(0), texelFetch(source, ivec3(0), 1));\n';
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'source (set 0, binding 1) is a sampler2DMSArray, which WebGL2 cannot read in a pass',
    });
  });

  it('leaves a program with a push constant block to the CPU path', () => {
    const params = 'layout(push_constant, std430) uniform Params { float scale; } params;\n';
    const plan = webgl2Plan(programOf(IMAGES + params, STORE));
    expect(plan).toEqual({ reason: 'a push constant block, which the WebGL2 path does not bind' });
  });

  it('leaves a program that asks an image its size to the CPU path', () => {
    const plan = webgl2Plan(programOf(IMAGES, '  ivec2 size = imageSize(dest);\n' + STORE));
    expect(plan).toEqual({ reason: 'a call to imageSize, which the WebGL2 passes do not emit' });
  });

  it('plans a program whose uncalled helper asks an image its size', () => {
    const helper = 'ivec2 sizeOfDest() { return imageSize(dest); }\n';
    const plan = webgl2Plan(programOf(IMAGES + helper, STORE));
    expect(plan).toMatchObject({ draws: [{ target: { kind: 'image', name: 'dest' } }] });
  });

  it('plans a program that builds, folds, multiplies and transposes non-square matrices', () => {
    const body = `  mat2x3 a = mat2x3(2.0) + mat2x3(1.0, 2.0, 3.0, 4.0, 5.0, 6.0);
  mat3x2 b = transpose(a) / 3.0;
  mat3x2 c = matrixCompMult(b, mat3x2(1.0)) - b;
  mat4x2 d = outerProduct(vec2(1.0), vec4(2.0));
  vec3 picked = a * vec2(1.0) + vec3(c * vec3(1.0), 1.0) + vec3((d * vec4(1.0)).xy, float(a == a));
  imageStore(dest, ivec2(gl_GlobalInvocationID.xy), vec4(picked, (b * a)[1].y));
`;
    expect(webgl2Plan(programOf(IMAGES, body))).toMatchObject({ draws: [{ target: { kind: 'image' } }] });
  });
});
