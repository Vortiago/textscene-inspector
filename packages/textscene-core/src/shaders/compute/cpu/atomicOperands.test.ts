import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an atomic function', () => {
  it('evaluates its value operand before it reads the target', () => {
    const values = floatResultsOf(`
shared uint counter;
uint operand() { counter = 5u; return 1u; }
void main() {
  counter = 0u;
  uint old = atomicAdd(counter, operand());
  result.values[0] = float(counter);
  result.values[1] = float(old);
}`);
    expect(values.slice(0, 2)).toEqual([6, 5]);
  });
});
