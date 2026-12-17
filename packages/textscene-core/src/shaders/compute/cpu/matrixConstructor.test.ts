import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a matrix built from one runtime scalar', () => {
  it('fills the diagonal of a non-square matrix and zeroes the rest', () => {
    const values = floatResultsOf(`
void main() {
  float s = 3.0 + float(gl_GlobalInvocationID.x);
  mat4x2 m = mat4x2(s);
  for (int c = 0; c < 4; c++) {
    result.values[c * 2] = m[c].x;
    result.values[c * 2 + 1] = m[c].y;
  }
}`);
    expect(values).toEqual([3, 0, 0, 3, 0, 0, 0, 0]);
  });
});
