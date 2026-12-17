import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a for condition', () => {
  it('runs every comma operand before each test', () => {
    const values = floatResultsOf(`
void main() {
  int j = 0;
  for (int i = 0; j++, i < 3; i++) {}
  result.values[0] = float(j);
}`);
    expect(values[0]).toBe(4);
  });
});
