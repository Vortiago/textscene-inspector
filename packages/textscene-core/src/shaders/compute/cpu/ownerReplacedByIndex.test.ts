import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

const ARRAY = `float a[2];
int replace() { a = float[2](4.0, 5.0); return 0; }`;
const MATRIX = `mat2 m;
int replace() { m = mat2(4.0, 5.0, 6.0, 7.0); return 0; }`;

/** The floats `main` leaves in `r.v`, where `replace()`, declared in `globals`, assigns a new owner. */
function resultOf(globals: string, main: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { float v[2]; } r;
${globals}
void main() {
${main}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'replace.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
  });
  return [...new Float32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}

describe('an index that replaces the array it indexes', () => {
  it('writes into the array the index left behind', () => {
    expect(
      resultOf(ARRAY, '  a = float[2](1.0, 2.0);\n  a[replace()] = 9.0;\n  r.v[0] = a[0];\n  r.v[1] = a[1];')
    ).toEqual([9, 5]);
  });

  it('reads from the array the index left behind', () => {
    expect(resultOf(ARRAY, '  a = float[2](1.0, 2.0);\n  r.v[0] = a[replace()];')).toEqual([4, 0]);
  });
});

describe('a row index that replaces the matrix it indexes', () => {
  const setUp = '  m = mat2(1.0, 2.0, 3.0, 4.0);\n';

  it('writes into the matrix the index left behind', () => {
    expect(
      resultOf(MATRIX, `${setUp}  m[0][replace()] = 9.0;\n  r.v[0] = m[0][0];\n  r.v[1] = m[0][1];`)
    ).toEqual([9, 5]);
  });

  it('reads from the matrix the index left behind', () => {
    expect(resultOf(MATRIX, `${setUp}  r.v[0] = m[0][replace()];`)).toEqual([4, 0]);
  });
});

describe('a row index that steps the index of its column', () => {
  const setUp =
    '  mat2 m = mat2(1.0, 2.0, 3.0, 4.0);\n  float g[2][2] = float[2][2](float[2](1.0, 2.0), float[2](3.0, 4.0));\n  int i = 0;\n';

  it('reads from the column chosen before the row index runs', () => {
    expect(resultOf('', `${setUp}  r.v[0] = m[i][i++];`)).toEqual([1, 0]);
  });

  it('writes into the column chosen before the row index runs', () => {
    expect(resultOf('', `${setUp}  m[i][i++] = 9.0;\n  r.v[0] = m[0][0];\n  r.v[1] = m[1][0];`)).toEqual([
      9, 3,
    ]);
  });

  it('reads from the inner array chosen before the outer index runs', () => {
    expect(resultOf('', `${setUp}  r.v[0] = g[i][i++];`)).toEqual([1, 0]);
  });
});

describe('a row index that atomically steps the index of its column', () => {
  const globals = 'shared uint i;';
  const setUp = '  i = 0u;\n  mat2 m = mat2(1.0, 2.0, 3.0, 4.0);\n';

  it('reads from the column chosen before the atomic runs', () => {
    expect(resultOf(globals, `${setUp}  r.v[0] = m[i][atomicAdd(i, 1u)];`)).toEqual([1, 0]);
  });

  it('writes into the column chosen before the atomic runs', () => {
    expect(
      resultOf(globals, `${setUp}  m[i][atomicAdd(i, 1u)] = 9.0;\n  r.v[0] = m[0][0];\n  r.v[1] = m[1][0];`)
    ).toEqual([9, 3]);
  });
});

describe('a whole-array assignment whose value steps its index', () => {
  it('writes into the element chosen before the value runs', () => {
    const setUp = '  float g[2][2] = float[2][2](float[2](1.0, 2.0), float[2](3.0, 4.0));\n  int i = 0;\n';
    expect(
      resultOf(
        '',
        `${setUp}  g[i] = float[2](float(i++) + 7.0, 8.0);\n  r.v[0] = g[0][0];\n  r.v[1] = g[1][0];`
      )
    ).toEqual([7, 3]);
  });
});
