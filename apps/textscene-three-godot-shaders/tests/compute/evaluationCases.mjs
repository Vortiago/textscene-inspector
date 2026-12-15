import { SHADER, WORD_BYTES, zeroBuffer } from './caseResources.mjs';

const OUT = 'layout(set = 0, binding = 0, std430) buffer Out { float values[]; } result;\n';

/** A case of one compute file, one dispatch of one group, writing four floats to `result.values`. */
const evaluationCase = (name, body) => ({
  name,
  files: { [SHADER]: `#[compute]\n#version 450\nlayout(local_size_x = 4) in;\n${OUT}${body}` },
  shader: SHADER,
  resources: [zeroBuffer(0, 0, 4 * WORD_BYTES)],
  dispatches: [{ groups: [1, 1, 1] }],
});

export const EVALUATION_CASES = [
  evaluationCase(
    'an atomic whose value operand writes its target',
    `shared uint counter;
uint operand() { counter = 5u; return 1u; }
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  counter = 0u;
  uint old = atomicAdd(counter, operand());
  result.values[0] = float(counter);
  result.values[1] = float(old);
}
`
  ),
  evaluationCase(
    'a whole array assigned inside a call that writes an element of it as an out argument',
    `float a[2];
void f(out float x) { a = float[2](4.0, 5.0); x = 9.0; }
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  f(a[0]);
  result.values[0] = a[0];
  result.values[1] = a[1];
}
`
  ),
  evaluationCase(
    'a const global that reads gl_WorkGroupSize',
    `const uint N = gl_WorkGroupSize.x * 2u;
void main() {
  result.values[gl_LocalInvocationIndex] = float(N + gl_LocalInvocationIndex);
}
`
  ),
  evaluationCase(
    'array constructors of a struct, sized and unsized',
    `struct S { float f; };
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  S s[2] = S[2](S(5.0), S(6.0));
  S t[] = S[](S(7.0));
  result.values[0] = s[1].f;
  result.values[1] = t[0].f;
}
`
  ),
  evaluationCase(
    'a built-in whose first out argument picks the element of its second',
    `void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  uint i = 0u;
  uint a[2] = uint[2](0u, 0u);
  umulExtended(0xffffffffu, 0xffffffffu, i, a[i]);
  result.values[0] = float(a[0]);
  result.values[1] = float(a[1]);
  result.values[2] = float(i);
}
`
  ),
];
