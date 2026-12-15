import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an out-of-range element of a local array of structs', () => {
  it('reads zero through a field and an element of it', () => {
    const values = floatResultsOf(`
struct S { float t[2]; };
void main() {
  S a[1];
  a[0].t[0] = 3.0;
  int i = 5;
  result.values[0] = a[i].t[0] + 1.0;
}`);
    expect(values[0]).toBe(1);
  });

  it('writes nothing through a field and an element of it', () => {
    const values = floatResultsOf(`
struct S { float t[2]; };
void main() {
  S a[1];
  a[0].t[0] = 3.0;
  int i = 5;
  a[i].t[0] = 7.0;
  result.values[0] = a[0].t[0];
}`);
    expect(values[0]).toBe(3);
  });

  it('reads zero through a swizzle of a vector field', () => {
    const values = floatResultsOf(`
struct S { vec2 v; };
void main() {
  S a[1];
  int i = 5;
  vec2 v = a[i].v.yx;
  result.values[0] = v.x + v.y + 1.0;
}`);
    expect(values[0]).toBe(1);
  });
});
