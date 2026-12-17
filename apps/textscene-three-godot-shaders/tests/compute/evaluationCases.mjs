import { SHADER, WORD_BYTES, zeroBuffer } from './caseResources.mjs';

const OUT = 'layout(set = 0, binding = 0, std430) buffer Out { float values[]; } result;\n';

/** A case of one compute file, one dispatch of one group, writing four floats to `result.values`. */
const evaluationCase = (name, body, { resources = [], specialization } = {}) => ({
  name,
  files: { [SHADER]: `#[compute]\n#version 450\nlayout(local_size_x = 4) in;\n${OUT}${body}` },
  shader: SHADER,
  resources: [zeroBuffer(0, 0, 4 * WORD_BYTES), ...resources],
  dispatches: [{ groups: [1, 1, 1] }],
  ...(specialization ? { specialization } : {}),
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
    'a matrix row index whose atomic steps the column index',
    `shared uint i;
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  i = 0u;
  mat2 m = mat2(1.0, 2.0, 3.0, 4.0);
  result.values[0] = m[i][atomicAdd(i, 1u)];
  m[i][atomicAdd(i, 1u)] = 9.0;
  result.values[1] = m[1][0];
  result.values[2] = m[1][1];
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
  evaluationCase(
    'a for condition with a comma operand',
    `void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  int j = 0;
  for (int i = 0; j++, i < 3; i++) {}
  result.values[0] = float(j);
}
`
  ),
  ...[
    ['past the end of an array', 'uint a[2]; a[2] = 1u;'],
    ['past the end of an array sized by a specialisation constant', 'uint a[N]; a[2] = 1u;'],
    ['past the end of a vector', 'vec4 v; v[4] = 1.0;'],
    ['past the end of a matrix', 'mat2 m; m[2] = vec2(1.0);'],
    ['that is negative', 'uint a[2]; a[-1] = 1u;'],
    ['that is a uint past the int range', 'uint a[2]; a[0xffffffffu] = 1u;'],
    ['of a const variable past the end', 'const int k = 2; uint a[2]; a[k] = 1u;'],
    ['of a specialisation constant', 'uint a[2]; a[N] = 1u;'],
    ['of an expression of a specialisation constant', 'uint a[2]; a[N + 1] = 1u;'],
    [
      'past the default end of an array sized by a specialisation constant expression',
      'uint a[N * 2]; a[4] = 1u;',
    ],
  ].map(([name, statement]) =>
    evaluationCase(
      `a constant index ${name}`,
      `layout(constant_id = 0) const int N = 2;
void main() {
  ${statement}
}
`
    )
  ),
  evaluationCase(
    'a buffer array sized by a specialisation constant',
    `layout(constant_id = 0) const int N = 2;
layout(set = 0, binding = 1, std430) buffer Items { uint a[N]; } items;
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  uint i = gl_LocalInvocationIndex + 3u;
  items.a[i] = 7u;
  result.values[0] = float(items.a[i]);
  result.values[1] = float(items.a.length());
}
`,
    { resources: [zeroBuffer(0, 1, 4 * WORD_BYTES)], specialization: [{ id: 0, type: 'int', value: 4 }] }
  ),
  evaluationCase(
    'a constant index within the default size of an array specialised smaller',
    `layout(constant_id = 0) const int N = 4;
void main() {
  uint a[N];
  a[3] = 1u;
}
`,
    { specialization: [{ id: 0, type: 'int', value: 2 }] }
  ),
  evaluationCase(
    'an expression of const locals past float precision',
    `void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  const float a = 16777216.0;
  const float b = 1.0;
  result.values[0] = (a + b) - a;
  result.values[1] = (a + b) > a ? 1.0 : 0.0;
}
`
  ),
  evaluationCase(
    'an expression of const globals past float precision',
    `const float a = 16777216.0;
const float b = 1.0;
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  result.values[0] = (a + b) - a;
}
`
  ),
  evaluationCase(
    'a swizzle assigned its own vector',
    `void main() {
  vec2 v = vec2(float(gl_LocalInvocationIndex) + 1.0, 2.0);
  v.yx = v;
  result.values[gl_LocalInvocationIndex] = v.x * 10.0 + v.y;
}
`
  ),
  ...[
    ['an operator', 'const int N = 1 + 1;'],
    ['a constructor', 'const float N = float(2);'],
    ['a const global', 'const int N = M * 2;'],
  ].map(([name, declaration]) =>
    evaluationCase(
      `a specialisation constant whose default is ${name}`,
      `const int M = 3;
layout(constant_id = 0) ${declaration}
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  result.values[0] = float(N);
}
`
    )
  ),
  ...[
    [
      'the operands of an operator',
      'int i = 1;\n  float x = float(i++) * 10.0 + float(i);',
      'x',
      '0.0',
      '0.0',
      '0.0',
    ],
    ['the arguments of a call', 'int i = 1;\n  float x = pair(i++, i);', 'x', '0.0', '0.0', '0.0'],
    [
      'an index and the value it is assigned',
      'int i = 0;\n  a[i] = float(i++ + 7);',
      'a[0]',
      'a[1]',
      'float(i)',
      '0.0',
    ],
    [
      'a compound assignment whose value changes its index',
      'int i = 0;\n  a[i] += float(++i);',
      'a[0]',
      'a[1]',
      'float(i)',
      '0.0',
    ],
    [
      'a compound assignment whose value replaces its target',
      'a[0] += replace();',
      'a[0]',
      'a[1]',
      '0.0',
      '0.0',
    ],
    [
      'a swizzle write whose value writes the vector',
      'v.yx = vec2(setV(), 3.0);',
      'v.x',
      'v.y',
      '0.0',
      '0.0',
    ],
    [
      'a choice that runs one side',
      'int i = 0;\n  float x = (i == 0) ? float(i++) : float(i--);',
      'x',
      'float(i)',
      '0.0',
      '0.0',
    ],
    [
      'a row index that steps the index of its column',
      'mat2 m = mat2(1.0, 2.0, 3.0, 4.0);\n  int i = 0;\n  float x = m[i][i++];\n  m[i - 1][i++] = 9.0;',
      'x',
      'm[0][1]',
      'm[1][1]',
      'float(i)',
    ],
    [
      'a whole-array assignment whose value moves its index',
      'float g[2][2] = float[2][2](float[2](1.0, 2.0), float[2](3.0, 4.0));\n  int i = 0;\n  g[i] = float[2](float(i++) + 7.0, 8.0);',
      'g[0][0]',
      'g[1][0]',
      'float(i)',
      '0.0',
    ],
    [
      'a vector operand before a call that writes it',
      'v = vec2(1.0, 2.0);\n  vec2 r = v + vec2(setV());',
      'r.x',
      'r.y',
      'v.x',
      '0.0',
    ],
    [
      'a selected vector whose index writes it',
      'float r = (gl_LocalInvocationIndex == 0u ? v : vec2(3.0))[int(setV()) - 1];',
      'r',
      'v.x',
      '0.0',
      '0.0',
    ],
    [
      'an out argument after an argument that moves its index',
      'int i = 0;\n  setOut(i++, a[i]);',
      'a[0]',
      'a[1]',
      'float(i)',
      '0.0',
    ],
  ].map(([name, body, ...reads]) =>
    evaluationCase(
      `evaluation order: ${name}`,
      `float a[2];
vec2 v;
float pair(int p, int q) { return float(p) * 10.0 + float(q); }
float replace() { a = float[2](4.0, 5.0); return 0.5; }
float setV() { v = vec2(8.0, 9.0); return 1.0; }
void setOut(int p, out float x) { x = float(p) + 20.0; }
void main() {
  if (gl_LocalInvocationIndex != 0u) return;
  a = float[2](1.0, 2.0);
  v = vec2(6.0, 7.0);
  ${body}
${reads.map((read, at) => `  result.values[${at}] = ${read};`).join('\n')}
}
`
    )
  ),
];
