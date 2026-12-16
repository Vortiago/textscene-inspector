import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { compiledFor } from './specialisedCompilations.js';

const SIZED_ARRAY = `#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const int N = 1;
void main() { uint a[N]; }
`;

const FLOAT_BITS = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Result { uint bits; } result;
layout(constant_id = 0) const float X = 1.0;
void main() { result.bits = floatBitsToUint(X); }
`;

function program(text = SIZED_ARRAY) {
  const compiled = compileComputeStage({ path: 'variants.glsl', text }).program;
  if (!compiled) throw new Error('expected the stage to compile');
  return compiled;
}

const valued = (value: number) => [{ id: 0, value }];

describe('compiledFor', () => {
  it('compiles a set of specialisation values once', () => {
    const shared = program();
    expect(compiledFor(shared, valued(5), false)).toBe(compiledFor(shared, valued(5), false));
  });

  it('keeps only the sets of values dispatched most recently', () => {
    const shared = program();
    const first = compiledFor(shared, valued(1), false);
    for (let value = 2; value <= 64; value++) compiledFor(shared, valued(value), false);
    expect(compiledFor(shared, valued(1), false)).not.toBe(first);
  });

  it.each([
    [0, -0],
    [Infinity, -Infinity],
    [Infinity, NaN],
  ])('compiles %s and %s apart, which JSON writes alike', (first, second) => {
    const shared = program(FLOAT_BITS);
    expect(compiledFor(shared, valued(first), false)).not.toBe(compiledFor(shared, valued(second), false));
  });
});
