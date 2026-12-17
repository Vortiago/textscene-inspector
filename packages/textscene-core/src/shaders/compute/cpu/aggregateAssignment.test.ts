import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a whole array assigned inside a call', () => {
  it('keeps the place an out argument copies out to', () => {
    const values = floatResultsOf(`
float a[2];
void f(out float x) { a = float[2](4.0, 5.0); x = 9.0; }
void main() {
  f(a[0]);
  result.values[0] = a[0];
  result.values[1] = a[1];
}`);
    expect(values.slice(0, 2)).toEqual([9, 5]);
  });
});

describe('a nested array assigned from its own parts', () => {
  it('reads every part before it writes one', () => {
    const values = floatResultsOf(`
void main() {
  vec2 a[2] = vec2[2](vec2(1.0, 2.0), vec2(3.0, 4.0));
  a = vec2[2](a[1], a[0]);
  result.values[0] = a[0].x;
  result.values[1] = a[0].y;
  result.values[2] = a[1].x;
  result.values[3] = a[1].y;
}`);
    expect(values.slice(0, 4)).toEqual([3, 4, 1, 2]);
  });
});

describe('an inout member of an array element out of range', () => {
  it('reads zero and writes nothing', () => {
    const values = floatResultsOf(`
struct S { float f; };
void inc(inout float x) { x += 1.0; result.values[0] = x; }
void main() {
  S s[2];
  s[0] = S(5.0);
  s[1] = S(6.0);
  int i = 3;
  inc(s[i].f);
  result.values[1] = s[0].f;
  result.values[2] = s[1].f;
}`);
    expect(values.slice(0, 3)).toEqual([1, 5, 6]);
  });
});
