import { floatsHex, SHADER, WORD_BYTES, zeroBuffer } from './caseResources.mjs';

/** A case of one compute file, one dispatch of one group, over `resources`. */
const layoutCase = (name, body, resources) => ({
  name,
  files: { [SHADER]: `#[compute]\n#version 450\nlayout(local_size_x = 1) in;\n${body}` },
  shader: SHADER,
  resources,
  dispatches: [{ groups: [1, 1, 1] }],
});

/** A buffer of `count` floats at set 0 and `binding`, each holding its own index plus one. */
const countedFloats = (binding, count) => ({
  set: 0,
  binding,
  type: 'storage buffer',
  bytes: floatsHex(Array.from({ length: count }, (_, index) => index + 1)),
});

const results = (binding, count) => zeroBuffer(0, binding, count * WORD_BYTES);

const OUT = (binding) =>
  `layout(set = 0, binding = ${binding}, std430) buffer Out { float values[]; } result;\n`;

/** A shader that Godot's glslang refuses, by the layout of its one block. */
const refusedCase = (name, block) => layoutCase(name, `${block}\nvoid main() { data.a = 1.0; }\n`, []);

export const LAYOUT_CASES = [
  layoutCase(
    'a row-major std430 block of mat2, mat2x3 and mat3x2 beside a column-major member',
    `layout(set = 0, binding = 0, std430, row_major) buffer Block {
  mat2 a; mat2x3 b; mat3x2 c; layout(column_major) mat2x3 d; float tail;
} data;
${OUT(1)}void main() {
  result.values[0] = data.a[0][1];
  result.values[1] = data.a[1][0];
  result.values[2] = data.b[1][0];
  result.values[3] = data.b[0][2];
  vec3 column = data.b[1];
  result.values[4] = column.z;
  result.values[5] = data.c[2][1];
  vec2 other = data.c[1];
  result.values[6] = other.y;
  result.values[7] = data.d[1][0];
  result.values[8] = data.tail;
  result.values[9] = data.b[1].zy.x;
  data.a[1][0] = 100.0;
  data.b[0] = vec3(101.0, 102.0, 103.0);
  data.c[2][1] = 104.0;
  data.d[1].y = 105.0;
  data.a[0] = vec2(106.0, 107.0);
}
`,
    [countedFloats(0, 32), results(1, 10)]
  ),
  layoutCase(
    'a default row-major buffer layout before a block with no order of its own',
    `layout(row_major) buffer;
layout(set = 0, binding = 0, std430) buffer Block { mat2 m; mat2x3 n; } data;
layout(set = 0, binding = 1, std430, column_major) buffer Other { mat2 m; } other;
${OUT(2)}void main() {
  result.values[0] = data.m[0][1];
  result.values[1] = data.n[1][2];
  result.values[2] = other.m[0][1];
  data.m[1][0] = 200.0;
}
`,
    [countedFloats(0, 16), countedFloats(1, 4), results(2, 3)]
  ),
  layoutCase(
    'a std430 block with member offset and align',
    `layout(set = 0, binding = 0, std430) buffer Block {
  float a; layout(offset = 16) float b; layout(align = 32) float c; vec2 d; layout(offset = 64) vec3 e; float f;
} data;
void main() {
  data.a = 1.0; data.b = 2.0; data.c = 3.0; data.d = vec2(4.0, 5.0); data.e = vec3(6.0, 7.0, 8.0); data.f = 9.0;
}
`,
    [zeroBuffer(0, 0, 32 * WORD_BYTES)]
  ),
  layoutCase(
    'a std140 block with member offset and align',
    `layout(set = 0, binding = 0, std140) buffer Block {
  float a; layout(align = 64) float b; float c[2]; layout(offset = 128) float d;
} data;
void main() {
  data.a = 1.0; data.b = 2.0; data.c[0] = 3.0; data.c[1] = 4.0; data.d = 5.0;
}
`,
    [zeroBuffer(0, 0, 48 * WORD_BYTES)]
  ),
  layoutCase(
    'a std430 block with an align of its own',
    `layout(set = 0, binding = 0, std430, align = 16) buffer Block { float a; float b; vec2 c; } data;
void main() { data.a = 1.0; data.b = 2.0; data.c = vec2(3.0, 4.0); }
`,
    [zeroBuffer(0, 0, 16 * WORD_BYTES)]
  ),
  refusedCase(
    'an offset on a block',
    'layout(set = 0, binding = 0, std430, offset = 16) buffer Block { float a; } data;'
  ),
  refusedCase(
    'a member offset that is no multiple of its alignment',
    'layout(set = 0, binding = 0, std430) buffer Block { layout(offset = 6) float a; } data;'
  ),
  refusedCase(
    'an align that is no power of 2',
    'layout(set = 0, binding = 0, std430) buffer Block { layout(align = 3) float a; } data;'
  ),
  {
    ...layoutCase('a local size of 0', '', []),
    files: {
      [SHADER]:
        '#[compute]\n#version 450\nlayout(local_size_x = 0) in;\nlayout(set = 0, binding = 0, std430) buffer B { float a; } data;\nvoid main() { data.a = 1.0; }\n',
    },
  },
  {
    ...layoutCase('a local size of 2048', '', []),
    files: {
      [SHADER]:
        '#[compute]\n#version 450\nlayout(local_size_x = 2048) in;\nlayout(set = 0, binding = 0, std430) buffer B { float a; } data;\nvoid main() { data.a = 1.0; }\n',
    },
  },
  layoutCase(
    'an inout argument with a dynamic index',
    `void inc(inout float x) { x += 10.0; }
${OUT(0)}void main() {
  float a[3] = float[3](1.0, 2.0, 3.0);
  int i = 0;
  inc(a[i++]);
  result.values[0] = a[0]; result.values[1] = a[1]; result.values[2] = a[2]; result.values[3] = float(i);
}
`,
    [results(0, 4)]
  ),
  layoutCase(
    'a write into a column of a local matrix',
    `${OUT(0)}void set(out float x) { x = 7.0; }
void main() {
  mat3 m = mat3(1.0);
  m[1][2] = 5.0;
  m[1].y = 2.0;
  mat3 n = mat3(0.0);
  int c = 2; int r = 1;
  n[c][r] += 4.0;
  set(n[0][0]);
  for (int k = 0; k < 9; k++) { result.values[k] = m[k / 3][k % 3]; result.values[9 + k] = n[k / 3][k % 3]; }
}
`,
    [results(0, 18)]
  ),
  layoutCase(
    'a matrix of a runtime scalar that is not square',
    `${OUT(0)}layout(set = 0, binding = 1, std430) buffer In { float s; } input_data;
void main() {
  mat4x2 m = mat4x2(input_data.s);
  mat2x4 n = mat2x4(input_data.s);
  for (int k = 0; k < 4; k++) { result.values[k * 2] = m[k].x; result.values[k * 2 + 1] = m[k].y; }
  for (int k = 0; k < 2; k++) for (int j = 0; j < 4; j++) result.values[8 + k * 4 + j] = n[k][j];
}
`,
    [results(0, 16), { set: 0, binding: 1, type: 'storage buffer', bytes: floatsHex([3]) }]
  ),
];
