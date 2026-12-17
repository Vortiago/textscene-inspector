import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const inMain = (body: string) => floatResultsOf(`void main() {\n${body}\n}`);

describe('a read-modify-write of one place', () => {
  it('steps a scalar and returns the value before a post-increment', () => {
    const values = inMain(`
  int i = 5;
  int before = i++;
  int after = ++i;
  result.values[0] = float(before);
  result.values[1] = float(after);
  result.values[2] = float(i);`);
    expect(values.slice(0, 3)).toEqual([5, 7, 7]);
  });

  it('keeps the value before a post-increment of a vector apart from the stepped one', () => {
    const values = inMain(`
  vec2 v = vec2(1.0, 2.0);
  vec2 before = v--;
  result.values[0] = before.x;
  result.values[1] = before.y;
  result.values[2] = v.x;
  result.values[3] = v.y;`);
    expect(values.slice(0, 4)).toEqual([1, 2, 0, 1]);
  });

  it('applies a compound assignment to a swizzle, each lane once', () => {
    const values = inMain(`
  vec4 v = vec4(1.0, 2.0, 3.0, 4.0);
  v.zx *= 10.0;
  result.values[0] = v.x;
  result.values[1] = v.y;
  result.values[2] = v.z;`);
    expect(values.slice(0, 3)).toEqual([10, 2, 30]);
  });

  it('evaluates the index of an element once for a compound assignment', () => {
    const values = inMain(`
  float items[2] = float[2](1.0, 2.0);
  int i = 0;
  items[i++] += 5.0;
  result.values[0] = items[0];
  result.values[1] = items[1];
  result.values[2] = float(i);`);
    expect(values.slice(0, 3)).toEqual([6, 2, 1]);
  });

  it('evaluates the index of a matrix column once for a compound assignment', () => {
    const values = inMain(`
  mat2 m = mat2(1.0, 2.0, 3.0, 4.0);
  int i = 0;
  m[i++] += vec2(10.0);
  result.values[0] = m[0].x;
  result.values[1] = m[0].y;
  result.values[2] = m[1].x;
  result.values[3] = float(i);`);
    expect(values.slice(0, 4)).toEqual([11, 12, 3, 1]);
  });

  it('returns the stored value of a compound assignment', () => {
    const values = inMain(`
  vec2 v = vec2(1.0);
  vec2 copy = (v += vec2(2.0));
  v.x = 0.0;
  result.values[0] = copy.x;
  result.values[1] = v.x;`);
    expect(values.slice(0, 2)).toEqual([3, 0]);
  });

  it('adds to a buffer element in place', () => {
    const values = floatResultsOf(`void main() {
  result.values[1] += 2.5;
  result.values[1] *= 2.0;
  result.values[0] = result.values[1]++;
}`);
    expect(values.slice(0, 2)).toEqual([5, 6]);
  });
});
