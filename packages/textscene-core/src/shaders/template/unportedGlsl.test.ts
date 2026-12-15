import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compute/compileCompute.js';

const HEAD = `#version 450
#extension GL_EXT_shader_explicit_arithmetic_types : require
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer B { uint v; } b;
`;

const refusalOf = (source: string) =>
  compileComputeStage({ path: 's.glsl', text: HEAD + source }).refusal?.message;

describe('a feature glslang accepts and the port does not run', () => {
  it('names 64-bit integers for a local of uint64_t', () => {
    expect(refusalOf('void main() { uint64_t x = uint64_t(b.v); b.v = uint(x); }\n')).toContain(
      'uint64_t is part of 64-bit integers'
    );
  });

  it('names 64-bit integers for a call of pack64', () => {
    expect(refusalOf('void main() { b.v = uint(pack64(uvec2(1u, 2u))); }\n')).toContain(
      'pack64 is part of 64-bit integers'
    );
  });

  it('names double precision for a parameter of double', () => {
    expect(refusalOf('uint f(double d) { return uint(d); }\nvoid main() { b.v = 0u; }\n')).toContain(
      'double is part of double precision floats'
    );
  });

  it('names 8-bit integers for a global of i8vec2', () => {
    expect(refusalOf('shared i8vec2 pair;\nvoid main() { b.v = 0u; }\n')).toContain(
      'i8vec2 is part of 8-bit integers'
    );
  });
});
