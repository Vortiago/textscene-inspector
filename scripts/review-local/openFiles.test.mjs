import { describe, expect, it } from 'vitest';
import { gitRepository } from '../githooks/gitRepository.testkit.mjs';
import { openFiles } from './openFiles.mjs';

/** A branch of one commit on `a.ts` and `b.ts`, with the log of a review that read both. */
function reviewedBranch() {
  const { git, commit } = gitRepository();
  const base = commit('a.ts', 'one\n');
  commit('b.ts', 'one\n');
  const reviewed = commit('a.ts', 'two\n');
  const openNow = (log) => openFiles({ base, commit: git('rev-parse', 'HEAD') }, log, git);
  const log = [{ commit: reviewed, files: openNow([]), findings: [] }];
  const startsNow = () => openNow(log).map(({ path, from }) => [path, from]);
  return { git, commit, base, reviewed, log, openNow, startsNow };
}

describe('openFiles', () => {
  it('starts each file of a change with no review from the base', () => {
    const { base, log, startsNow } = reviewedBranch();
    log.length = 0;
    expect(startsNow()).toEqual([
      ['a.ts', base],
      ['b.ts', base],
    ]);
  });

  it('starts a fix from the last review of its file, with the lines of the fix alone', () => {
    const { commit, base, reviewed, log, openNow } = reviewedBranch();
    commit('a.ts', 'two\nthree\n');
    commit('c.ts', 'one\ntwo\n');
    expect(openNow(log)).toEqual([
      expect.objectContaining({ path: 'a.ts', from: reviewed, lines: 1 }),
      expect.objectContaining({ path: 'c.ts', from: base, lines: 2 }),
    ]);
  });

  it('leaves out a file once a review read its fix', () => {
    const { commit, log, openNow } = reviewedBranch();
    const fix = commit('a.ts', 'three\n');
    log.push({ commit: fix, files: openNow(log), findings: [] });
    expect(openNow(log)).toEqual([]);
  });

  it('starts from the last review that the branch still holds, after an amend of the fix', () => {
    const { git, commit, reviewed, log, openNow, startsNow } = reviewedBranch();
    log.push({ commit: commit('a.ts', 'three\n'), files: openNow(log), findings: [] });
    git('reset', '-q', '--soft', 'HEAD~1');
    commit('a.ts', 'four\n');
    expect(startsNow()).toEqual([['a.ts', reviewed]]);
  });

  it('starts from the base when the branch holds no review of the file (edge case)', () => {
    const { git, commit, base, startsNow } = reviewedBranch();
    git('reset', '-q', '--soft', 'HEAD~1');
    commit('a.ts', 'three\n');
    expect(startsNow()).toEqual([['a.ts', base]]);
  });
});
