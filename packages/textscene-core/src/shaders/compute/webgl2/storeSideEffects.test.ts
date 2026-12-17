import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { storeWritingState } from './storeSideEffects.js';

const IMAGES = `layout(set = 0, binding = 0, rgba8) uniform image2D first;
layout(set = 0, binding = 1, rgba8) uniform image2D second;
`;

function programOf(body: string, helpers = '') {
  const text = `#version 450\nlayout(local_size_x = 8) in;\n${IMAGES}${helpers}void main() {\nint n = 0;\n${body}\n}\n`;
  const { program, refusal } = compileComputeStage({ path: 'stores.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('storeWritingState', () => {
  it('gives nothing for a program with no store', () => {
    expect(storeWritingState(programOf(''))).toBeUndefined();
  });

  it('gives nothing for one store, whose operands a single pass keeps', () => {
    expect(storeWritingState(programOf('imageStore(first, ivec2(n++, 0), vec4(1.0));'))).toBeUndefined();
  });

  it('gives nothing for two stores whose operands only read', () => {
    const body = 'imageStore(first, ivec2(n, 0), vec4(1.0));\nimageStore(second, ivec2(n, 1), vec4(1.0));';
    expect(storeWritingState(programOf(body))).toBeUndefined();
  });

  it('names the store whose operand increments a variable', () => {
    const body = 'imageStore(first, ivec2(0), vec4(1.0));\nimageStore(second, ivec2(n++, 0), vec4(1.0));';
    expect(storeWritingState(programOf(body))).toMatchObject({
      function: 'imageStore',
      position: { line: 8 },
    });
  });

  it('names the first such store of several', () => {
    const body =
      'imageStore(first, ivec2(n++, 0), vec4(1.0));\nimageStore(second, ivec2(n++, 0), vec4(1.0));';
    expect(storeWritingState(programOf(body))?.position.line).toBe(7);
  });

  it('names the store whose operand calls a function that writes a global', () => {
    const helpers = 'int counter = 0;\nint next() { counter += 1; return counter; }\n';
    const body = 'imageStore(first, ivec2(0), vec4(1.0));\nimageStore(second, ivec2(next(), 0), vec4(1.0));';
    expect(storeWritingState(programOf(body, helpers))).toBeDefined();
  });

  it('gives nothing for a store whose operand calls a function that writes only its locals', () => {
    const helpers = 'int pure(int a) { int b = a; b += 1; return b; }\n';
    const body = 'imageStore(first, ivec2(0), vec4(1.0));\nimageStore(second, ivec2(pure(n), 0), vec4(1.0));';
    expect(storeWritingState(programOf(body, helpers))).toBeUndefined();
  });
});
