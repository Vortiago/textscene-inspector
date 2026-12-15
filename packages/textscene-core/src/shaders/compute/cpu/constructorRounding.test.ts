import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const first = (declarations: string) =>
  floatResultsOf(`void main() {
  float s = 1.0 / 3.0 + float(gl_GlobalInvocationID.x);
${declarations}
}`)[0];

describe('a matrix constructor that converts its lanes', () => {
  it.each([
    [
      'a matrix of the same size',
      'mat2 m = mat2(s); f16mat2 h = f16mat2(m); result.values[0] = float(h[0][0]);',
    ],
    ['a larger matrix', 'mat3 m = mat3(s); f16mat2 h = f16mat2(m); result.values[0] = float(h[0][0]);'],
    ['a smaller matrix', 'mat2 m = mat2(s); f16mat3 h = f16mat3(m); result.values[0] = float(h[0][0]);'],
  ])('rounds the copied lanes of %s to the target scalar', (_name, body) => {
    expect(first(body)).toBe(0.333251953125);
  });
});
