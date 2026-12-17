import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const inMain = (body: string) => floatResultsOf(`void main() {\n${body}\n}`);

describe('== and != on arrays', () => {
  it('compares the elements of two scalar arrays', () => {
    const values = inMain(`
  float a[2] = float[2](1.0, 2.0);
  float b[2] = float[2](1.0, 2.0);
  float c[2] = float[2](1.0, 3.0);
  result.values[0] = a == b ? 1.0 : 0.0;
  result.values[1] = a != b ? 1.0 : 0.0;
  result.values[2] = a == c ? 1.0 : 0.0;
  result.values[3] = a != c ? 1.0 : 0.0;`);
    expect(values.slice(0, 4)).toEqual([1, 0, 0, 1]);
  });
});
