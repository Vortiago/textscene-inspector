import { describe, expect, it } from 'vitest';
import { gitRepository } from '../githooks/gitRepository.testkit.mjs';
import { openRanges } from './openRanges.mjs';

/** A branch of one commit on `a.ts` and `b.ts`, with the log of a review that read both. */
function reviewedBranch() {
  const { git, commit } = gitRepository();
  const base = commit('a.ts', 'one\n');
  commit('b.ts', 'one\n');
  const reviewed = commit('a.ts', 'two\n');
  const [{ files }] = openRanges({ base, commit: reviewed }, [], git);
  const log = [{ base, commit: reviewed, files, findings: [] }];
  const rangesNow = () => {
    const ranges = openRanges({ base, commit: git('rev-parse', 'HEAD') }, log, git);
    return ranges.map((range) => ({ base: range.base, paths: range.files.map(({ path }) => path) }));
  };
  return { git, commit, base, reviewed, log, rangesNow };
}

describe('openRanges', () => {
  it('gives each file of a change with no review from the base', () => {
    const { base, log, rangesNow } = reviewedBranch();
    log.length = 0;
    expect(rangesNow()).toEqual([{ base, paths: ['a.ts', 'b.ts'] }]);
  });

  it('gives a fix from the last review of its file, and a new file from the base', () => {
    const { commit, base, reviewed, rangesNow } = reviewedBranch();
    commit('a.ts', 'three\n');
    commit('c.ts', 'one\n');
    expect(rangesNow()).toEqual([
      { base: reviewed, paths: ['a.ts'] },
      { base, paths: ['c.ts'] },
    ]);
  });

  it('leaves nothing open once a review read the fix', () => {
    const { git, commit, base, reviewed, log, rangesNow } = reviewedBranch();
    const fix = commit('a.ts', 'three\n');
    const [{ files }] = openRanges({ base, commit: fix }, log, git);
    log.push({ base: reviewed, commit: fix, files, findings: [] });
    expect(rangesNow()).toEqual([]);
  });

  it('gives the whole change of a file when an amend took its review out of the branch', () => {
    const { git, commit, base, rangesNow } = reviewedBranch();
    git('reset', '-q', '--soft', 'HEAD~1');
    commit('a.ts', 'three\n');
    expect(rangesNow()).toEqual([{ base, paths: ['a.ts'] }]);
  });
});
