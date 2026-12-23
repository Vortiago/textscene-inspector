import { describe, expect, it } from 'vitest';
import { gitRepository } from '../githooks/gitRepository.testkit.mjs';
import { changedLineTest, readChangedLines } from './changedLines.mjs';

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
  '@@ -60,2 +58 @@',
  '-if (!mesh) return;',
  '-const a = 1;',
  '+const a = 2;',
  '--- a/gone.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-export const gone = 1;',
].join('\n');

describe('changedLineTest', () => {
  const isChanged = changedLineTest({ changed: ['a.ts', 'mode.ts'], deleted: ['gone.ts'] }, DIFF);
  const isChangedAt = (path) => (line) => isChanged({ path, line });

  it('tells the lines a hunk adds from the ones around it', () => {
    expect([2, 3, 4, 5].map(isChangedAt('a.ts'))).toEqual([false, true, true, false]);
  });

  it('counts the line on each side of a removed one, where a review reports what is now missing', () => {
    expect([39, 40, 41, 42].map(isChangedAt('a.ts'))).toEqual([false, true, true, false]);
  });

  it('counts the line on each side of a hunk that removes more than it adds', () => {
    expect([56, 57, 58, 59, 60].map(isChangedAt('a.ts'))).toEqual([false, true, true, true, false]);
  });

  it('counts no line of a file whose mode alone changed (edge case)', () => {
    expect(isChanged({ path: 'mode.ts', line: 7 })).toBe(false);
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

describe('readChangedLines', () => {
  it('reads what a commit changes since another one, whatever came later', () => {
    const { git, commit } = gitRepository();
    const base = commit('a.ts', 'one\ntwo\nthree\nfour\n');
    const reviewed = commit('a.ts', 'one\ntwo\nthree\nfourth\n');
    commit('a.ts', 'first\ntwo\nthree\nfourth\n');
    const isChanged = readChangedLines(base, reviewed, git);
    expect([1, 2, 3, 4].map((line) => isChanged({ path: 'a.ts', line }))).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});
