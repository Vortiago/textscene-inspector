import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a const global that reads gl_WorkGroupSize', () => {
  it('takes the compiled workgroup size', () => {
    const values = floatResultsOf(`
const uint N = gl_WorkGroupSize.x;
void main() {
  result.values[0] = float(N);
}`);
    expect(values[0]).toBe(1);
  });
});
