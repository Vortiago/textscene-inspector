import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

const WORDS = 32;

/** Runs `body` over `block`, each word holding its index plus one as a float, and returns both buffers. */
function run(block: string, body: string) {
  const text = `#version 450
layout(local_size_x = 1) in;
${block} data;
layout(set = 0, binding = 1, std430) buffer Out { float values[8]; } result;
void main() {
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'rowMajor.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, buffer: new Float32Array(Array.from({ length: WORDS }, (_, i) => i + 1)).buffer },
      { set: 0, binding: 1, buffer: new ArrayBuffer(32) },
    ],
  });
  return {
    words: [...new Float32Array(bindings[0]!.buffer!)],
    values: [...new Float32Array(bindings[1]!.buffer!)],
  };
}

const ROW_MAJOR_430 = 'layout(set = 0, binding = 0, std430, row_major) buffer Block';

describe('a row-major matrix in a buffer block', () => {
  it('reads a square matrix by rows', () => {
    const { values } = run(
      `${ROW_MAJOR_430} { mat2 m; }`,
      `result.values[0] = data.m[0][1];
  result.values[1] = data.m[1][0];`
    );
    expect(values.slice(0, 2)).toEqual([3, 2]);
  });

  it('reads a non-square matrix as one row vector per row', () => {
    const { values } = run(
      `${ROW_MAJOR_430} { mat2x3 n; float tail; }`,
      `result.values[0] = data.n[1][0];
  result.values[1] = data.n[0][1];
  result.values[2] = data.n[1][2];
  result.values[3] = data.tail;
  vec3 column = data.n[1];
  result.values[4] = column.x;
  result.values[5] = column.y;
  result.values[6] = column.z;
  result.values[7] = data.n[1].zy.x;`
    );
    expect(values).toEqual([2, 3, 6, 7, 2, 4, 6, 6]);
  });

  it('writes a matrix, a column and one lane by rows', () => {
    const { words } = run(
      `${ROW_MAJOR_430} { mat2x3 n; }`,
      `data.n = mat2x3(10.0, 11.0, 12.0, 13.0, 14.0, 15.0);
  data.n[0] = vec3(20.0, 21.0, 22.0);
  data.n[1][2] = 30.0;`
    );
    expect(words.slice(0, 7)).toEqual([20, 13, 21, 14, 22, 30, 7]);
  });

  it('keeps a column-major member of the block by columns', () => {
    const { values } = run(
      `${ROW_MAJOR_430} { mat2x3 n; layout(column_major) mat2x3 c; float tail; }`,
      `result.values[0] = data.c[1][0];
  result.values[1] = data.tail;`
    );
    expect(values.slice(0, 2)).toEqual([13, 17]);
  });

  it('strides a std140 row of a non-square matrix to 16 bytes', () => {
    const { values } = run(
      'layout(set = 0, binding = 0, std140, row_major) buffer Block { mat2x3 n; float tail; }',
      `result.values[0] = data.n[1][2];
  result.values[1] = data.tail;`
    );
    expect(values.slice(0, 2)).toEqual([10, 13]);
  });

  it('reads a matrix inside a struct and an array of matrices by rows', () => {
    const { values } = run(
      `struct Holder { mat2 m; };
${ROW_MAJOR_430} { Holder holder[2]; mat2 list[2]; }`,
      `result.values[0] = data.holder[1].m[0][1];
  result.values[1] = data.list[1][1][0];`
    );
    expect(values.slice(0, 2)).toEqual([7, 14]);
  });
});

describe('a default layout before a block', () => {
  it('makes the matrices of a later buffer block row-major', () => {
    const { values } = run(
      `layout(row_major) buffer;
layout(set = 0, binding = 0, std430) buffer Block { mat2 m; }`,
      'result.values[0] = data.m[0][1];'
    );
    expect(values[0]).toBe(3);
  });

  it('is overridden by the layout of the block', () => {
    const { values } = run(
      `layout(row_major) buffer;
layout(set = 0, binding = 0, std430, column_major) buffer Block { mat2 m; }`,
      'result.values[0] = data.m[0][1];'
    );
    expect(values[0]).toBe(2);
  });

  it('leaves a block of the other storage column-major', () => {
    const { values } = run(
      `layout(row_major) uniform;
layout(set = 0, binding = 0, std430) buffer Block { mat2 m; }`,
      'result.values[0] = data.m[0][1];'
    );
    expect(values[0]).toBe(2);
  });

  it('sets the packing of a later block', () => {
    const { values } = run(
      `layout(std140) buffer;
layout(set = 0, binding = 0) buffer Block { float a[2]; float tail; }`,
      'result.values[0] = data.tail;'
    );
    expect(values[0]).toBe(9);
  });
});

describe('the offset and the align of a block member', () => {
  it('places a member at its offset', () => {
    const { values } = run(
      `layout(set = 0, binding = 0, std430) buffer Block { float a; layout(offset = 16) float b; }`,
      'result.values[0] = data.b;'
    );
    expect(values[0]).toBe(5);
  });

  it('raises the alignment of a member to its align', () => {
    const { values } = run(
      `layout(set = 0, binding = 0, std430) buffer Block { float a; layout(align = 32) float b; }`,
      'result.values[0] = data.b;'
    );
    expect(values[0]).toBe(9);
  });

  it('gives each member the align of the block', () => {
    const { values } = run(
      `layout(set = 0, binding = 0, std430, align = 16) buffer Block { float a; float b; }`,
      'result.values[0] = data.b;'
    );
    expect(values[0]).toBe(5);
  });
});

describe('a layout glslang refuses on a block', () => {
  const refusalOf = (block: string) =>
    compileComputeStage({
      path: 'refused.glsl',
      text: `#version 450\nlayout(local_size_x = 1) in;\n${block}\nvoid main() {}`,
    }).refusal?.message;

  it.each([
    [
      'layout(set = 0, binding = 0, std430, offset = 16) buffer Block { float a; } data;',
      "'offset' : only applies to block members, not blocks",
    ],
    [
      'layout(set = 0, binding = 0, std430) buffer Block { layout(offset = 6) float a; } data;',
      "'offset' : must be a multiple of the member's alignment (layout offset = 6 | member alignment = 4)",
    ],
    [
      'layout(set = 0, binding = 0, std430) buffer Block { layout(align = 3) float a; } data;',
      "'align' : must be a power of 2",
    ],
    [
      'layout(align = 16) buffer;',
      "'layout qualifier' : cannot use offset or align qualifiers in a default qualifier declaration (declaration with no type)",
    ],
  ])('names the refusal of %s', (block, message) => {
    expect(refusalOf(block)).toBe(message);
  });
});
