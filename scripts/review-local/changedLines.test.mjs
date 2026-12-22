import { describe, expect, it } from 'vitest';
import { changedLineTest } from './changedLines.mjs';

const DIFF = [
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -3 +3,2 @@',
  '-old',
  '+new',
  '+newer',
  '@@ -40,2 +40,0 @@',
  '-if (!mesh) return;',
  '-',
  '--- a/gone.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-export const gone = 1;',
].join('\n');

describe('changedLineTest', () => {
  const isChanged = changedLineTest(['a.ts', 'gone.ts'], DIFF);
  const isChangedAt = (path) => (line) => isChanged({ path, line });

  it('tells the lines a hunk adds from the ones around it', () => {
    expect([2, 3, 4, 5].map(isChangedAt('a.ts'))).toEqual([false, true, true, false]);
  });

  it('counts the line on each side of a removed one, where a review reports what is now missing', () => {
    expect([39, 40, 41, 42].map(isChangedAt('a.ts'))).toEqual([false, true, true, false]);
  });

  it('counts a finding on a whole file as one on a changed line', () => {
    expect(isChanged({ path: 'a.ts', line: null })).toBe(true);
  });

  it('counts every line of a file the change deletes (edge case)', () => {
    expect(isChanged({ path: 'gone.ts', line: 7 })).toBe(true);
  });

  it.each([7, null])('counts no place of a file outside the change, at line %s', (line) => {
    expect(isChanged({ path: 'a/caller.ts', line })).toBe(false);
  });
});
