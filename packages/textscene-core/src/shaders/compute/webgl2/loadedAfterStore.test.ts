import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { imageLoadedAfterStore } from './loadedAfterStore.js';

const IMAGES = `layout(set = 0, binding = 0, rgba8) uniform image2D first;
layout(set = 0, binding = 1, rgba8) uniform image2D second;
`;

function programOf(body: string, helpers = '') {
  const text = `#version 450\nlayout(local_size_x = 8) in;\n${IMAGES}${helpers}void main() {\nivec2 p = ivec2(0);\n${body}\n}\n`;
  const { program, refusal } = compileComputeStage({ path: 'loads.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('imageLoadedAfterStore', () => {
  it('gives nothing for a program that touches no image', () => {
    expect(imageLoadedAfterStore(programOf(''))).toBeUndefined();
  });

  it('gives nothing for a load before the store', () => {
    expect(
      imageLoadedAfterStore(programOf('vec4 v = imageLoad(first, p);\nimageStore(first, p, v);'))
    ).toBeUndefined();
  });

  it('names the image a load follows a store to', () => {
    const body = 'imageStore(first, p, vec4(1.0));\nvec4 v = imageLoad(first, p);';
    expect(imageLoadedAfterStore(programOf(body))).toBe('first');
  });

  it('gives nothing for a load of another image than the one stored', () => {
    const body = 'imageStore(first, p, vec4(1.0));\nvec4 v = imageLoad(second, p);';
    expect(imageLoadedAfterStore(programOf(body))).toBeUndefined();
  });

  it('names the image where the load sits in a function main calls after the store', () => {
    const helpers = 'vec4 read() { return imageLoad(second, ivec2(0)); }\n';
    const body = 'imageStore(second, p, vec4(1.0));\nvec4 v = read();';
    expect(imageLoadedAfterStore(programOf(body, helpers))).toBe('second');
  });

  it('names the image where the store sits in a function main calls before the load', () => {
    const helpers = 'void write() { imageStore(first, ivec2(0), vec4(1.0)); }\n';
    expect(imageLoadedAfterStore(programOf('write();\nvec4 v = imageLoad(first, p);', helpers))).toBe(
      'first'
    );
  });

  it('names the image of a loop that loads before it stores, since the loop runs twice', () => {
    const body = 'for (int i = 0; i < 2; i++) {\nvec4 v = imageLoad(first, p);\nimageStore(first, p, v);\n}';
    expect(imageLoadedAfterStore(programOf(body))).toBe('first');
  });
});
