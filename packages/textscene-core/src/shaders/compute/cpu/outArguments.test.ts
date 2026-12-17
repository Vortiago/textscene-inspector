import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an out argument with a dynamic index', () => {
  it('evaluates the index once for the copy-in and the copy-out', () => {
    const values = floatResultsOf(`
void inc(inout float x) { x += 10.0; }
void main() {
  float a[3] = float[3](1.0, 2.0, 3.0);
  int i = 0;
  inc(a[i++]);
  result.values[0] = a[0];
  result.values[1] = a[1];
  result.values[2] = a[2];
  result.values[3] = float(i);
}`);
    expect(values.slice(0, 4)).toEqual([11, 2, 3, 1]);
  });
});
