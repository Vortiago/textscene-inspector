import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an array constructor of a struct', () => {
  it('builds a sized and an unsized array of struct values', () => {
    const values = floatResultsOf(`
struct S { float f; };
void main() {
  S s[2] = S[2](S(5.0), S(6.0));
  S t[] = S[](S(7.0));
  result.values[0] = s[1].f;
  result.values[1] = t[0].f;
}`);
    expect(values.slice(0, 2)).toEqual([6, 7]);
  });
});
