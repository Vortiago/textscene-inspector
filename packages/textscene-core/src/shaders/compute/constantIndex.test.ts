import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { dispatchCompute } from './dispatchCompute.js';

/** The refusal message of `body` in main, after a specialisation constant `N` of 2, or nothing. */
function refusalOf(body: string): string | undefined {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const int N = 2;
struct S { uint a[N * 2]; uint b[2]; };
void main() {
${body}
}
`;
  return compileComputeStage({ path: 'shader.glsl', text }).refusal?.message;
}

describe('a constant index', () => {
  it.each([
    ['an array', 'uint a[2]; a[2] = 1u;', "'[' :  array index out of range '2'"],
    [
      'an array sized by a specialisation constant',
      'uint a[N]; a[2] = 1u;',
      "'[' :  array index out of range '2'",
    ],
    [
      'an array beside one sized by an expression of a specialisation constant',
      'uint a[N * 2]; uint b[2]; b[2] = 1u;',
      "'[' :  array index out of range '2'",
    ],
    [
      'a struct member beside one sized by an expression of a specialisation constant',
      'S s; s.b[2] = 1u;',
      "'[' :  array index out of range '2'",
    ],
    ['a vector', 'vec4 v; v[4] = 1.0;', "'[' :  vector index out of range '4'"],
    ['a matrix', 'mat2 m; m[2] = vec2(1.0);', "'[' :  matrix index out of range '2'"],
    ['any value, when it is negative', 'uint a[2]; a[-1] = 1u;', "'[' :  index out of range '-1'"],
    [
      'any value, when it is a uint past the int range',
      'uint a[2]; a[0xffffffffu] = 1u;',
      "'[' :  index out of range '-1'",
    ],
  ])('refuses an index out of the range of %s', (_, body, message) => {
    expect(refusalOf(body)).toBe(message);
  });

  it('refuses a const variable past the end', () => {
    expect(refusalOf('const int k = 2; uint a[2]; a[k] = 1u;')).toBe("'[' :  array index out of range '2'");
  });

  it.each([
    ['a specialisation constant', 'uint a[2]; a[N] = 1u;'],
    ['an expression of a specialisation constant', 'uint a[2]; a[N + 1] = 1u;'],
    ['a variable', 'int i = 5; uint a[2]; a[i] = 1u;'],
    ['the last element', 'uint a[2]; a[1] = 1u;'],
    [
      'any index into an array sized by an expression of a specialisation constant',
      'uint a[N * 2]; a[4] = 1u;',
    ],
    [
      'any index into a struct member sized by an expression of a specialisation constant',
      'S s; s.a[4] = 1u;',
    ],
  ])('accepts %s', (_, body) => {
    expect(refusalOf(body)).toBeUndefined();
  });
});

describe('a constant index into an array sized by a specialisation constant', () => {
  it('is checked against the default size only, so a smaller specialised size still runs', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const int N = 4;
void main() { uint a[N]; a[3] = 1u; }
`;
    const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
    if (!program) throw new Error(refusal.message);
    const run = () =>
      dispatchCompute(program, { groups: [1, 1, 1], bindings: [], specialization: [{ id: 0, value: 2 }] });
    expect(run).not.toThrow();
  });
});
