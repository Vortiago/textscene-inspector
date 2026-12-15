import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { dispatchCompute } from './dispatchCompute.js';

/** The float `N` holds when `declaration` declares it and the dispatch gives no specialisation. */
function defaultOf(declaration: string): number {
  const text = `#version 450
layout(local_size_x = 1) in;
const int M = 3;
${declaration}
layout(set = 0, binding = 0, std430) buffer Results { float value; } result;
void main() {
  result.value = float(N);
}
`;
  const { program, refusal } = compileComputeStage({ path: 'specializationDefault.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(4) }],
  });
  return new Float32Array(bindings[0]!.buffer!)[0]!;
}

describe('a specialisation constant whose default is a constant expression', () => {
  it.each([
    ['an operator', 'layout(constant_id = 0) const int N = 1 + 1;', 2],
    ['a constructor', 'layout(constant_id = 0) const float N = float(2);', 2],
    ['a const global', 'layout(constant_id = 0) const int N = M * 2;', 6],
    [
      'a component of a const vector',
      'const ivec2 V = ivec2(2, 3);\nlayout(constant_id = 0) const int N = V.y;',
      3,
    ],
    [
      'an index into a const vector',
      'const ivec2 V = ivec2(2, 3);\nlayout(constant_id = 0) const int N = V[0];',
      2,
    ],
  ])('takes the folded value of %s', (_, declaration, expected) => {
    expect(defaultOf(declaration)).toBe(expected);
  });
});
