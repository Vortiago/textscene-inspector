import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a built-in with several out arguments', () => {
  it('finds every out place before it writes the first', () => {
    const values = floatResultsOf(`
void main() {
  uint i = 0u;
  uint a[2] = uint[2](0u, 0u);
  umulExtended(0xffffffffu, 0xffffffffu, i, a[i]);
  result.values[0] = float(a[0]);
  result.values[1] = float(a[1]);
  result.values[2] = float(i == 0xfffffffeu);
}`);
    expect(values.slice(0, 3)).toEqual([1, 0, 1]);
  });
});
