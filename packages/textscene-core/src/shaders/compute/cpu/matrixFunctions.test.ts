import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const inMain = (body: string) => floatResultsOf(`void main() {\n${body}\n}`);

describe('determinant', () => {
  it('gives the determinant of a mat2, a mat3 and a mat4', () => {
    const values = inMain(`
  result.values[0] = determinant(mat2(1.0, 2.0, 3.0, 4.0));
  result.values[1] = determinant(mat3(2.0, 0.0, 1.0, 1.0, 3.0, 2.0, 1.0, 1.0, 2.0));
  result.values[2] = determinant(mat4(2.0, 0.0, 0.0, 1.0, 0.0, 3.0, 1.0, 0.0, 0.0, 0.0, 4.0, 0.0, 1.0, 0.0, 0.0, 5.0));`);
    expect(values.slice(0, 3)).toEqual([-2, 6, 108]);
  });
});

describe('inverse', () => {
  it('gives the inverse of a mat2', () => {
    const values = inMain(`
  mat2 inverted = inverse(mat2(4.0, 2.0, 7.0, 6.0));
  result.values[0] = inverted[0].x;
  result.values[1] = inverted[0].y;
  result.values[2] = inverted[1].x;
  result.values[3] = inverted[1].y;`);
    expect(values.slice(0, 4)).toEqual([0.6, -0.2, -0.7, 0.4].map(Math.fround));
  });

  it('gives a mat3 that multiplies back to the identity', () => {
    const values = inMain(`
  mat3 m = mat3(2.0, 0.0, 1.0, 1.0, 3.0, 2.0, 1.0, 1.0, 2.0);
  mat3 product = m * inverse(m);
  for (int i = 0; i < 3; i++) result.values[i] = product[i][i];
  result.values[3] = product[1].x;
  result.values[4] = product[2].y;`);
    for (const lane of values.slice(0, 3)) expect(lane).toBeCloseTo(1, 5);
    for (const lane of values.slice(3, 5)) expect(lane).toBeCloseTo(0, 5);
  });

  it('gives a mat4 that multiplies back to the identity', () => {
    const values = inMain(`
  mat4 m = mat4(2.0, 0.0, 0.0, 1.0, 0.0, 3.0, 1.0, 0.0, 0.0, 0.0, 4.0, 0.0, 1.0, 0.0, 0.0, 5.0);
  mat4 product = m * inverse(m);
  for (int i = 0; i < 4; i++) result.values[i] = product[i][i];
  result.values[4] = product[3].x;
  result.values[5] = product[1].z;`);
    for (const lane of values.slice(0, 4)) expect(lane).toBeCloseTo(1, 5);
    for (const lane of values.slice(4, 6)) expect(lane).toBeCloseTo(0, 5);
  });
});
