import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const DUMP = `
  for (int column = 0; column < 3; column++)
    for (int row = 0; row < 2; row++) result.values[column * 2 + row] = m[column][row];`;

const inMain = (body: string) => floatResultsOf(`void main() {\n${body}${DUMP}\n}`).slice(0, 6);

describe('a write into a column of a local matrix', () => {
  it('stores one lane of a column', () => {
    expect(inMain('mat3x2 m = mat3x2(1.0); m[1][1] = 5.0;')).toEqual([1, 0, 0, 5, 0, 0]);
  });

  it('stores a swizzled lane of a column', () => {
    expect(inMain('mat3x2 m = mat3x2(0.0); m[1].y = 2.0;')).toEqual([0, 0, 0, 2, 0, 0]);
  });

  it('adds to a lane that two dynamic indices pick', () => {
    expect(inMain('mat3x2 m = mat3x2(0.0); int c = 2; int r = 1; m[c][r] += 4.0;')).toEqual([
      0, 0, 0, 0, 0, 4,
    ]);
  });

  it('writes a lane of a column through an out argument', () => {
    const values = floatResultsOf(`void set(out float x) { x = 7.0; }
void main() {
  mat3x2 m = mat3x2(0.0);
  set(m[1][0]);${DUMP}
}`);
    expect(values.slice(0, 6)).toEqual([0, 0, 7, 0, 0, 0]);
  });
});
