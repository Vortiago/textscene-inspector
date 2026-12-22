import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { logPathOf, readReviewLog, writeReviewLog } from './reviewLogFile.mjs';

const branch = `test/review-log-${process.pid}`;
const run = (tree) => ({
  tree,
  base: 'b1',
  commit: 'c1',
  groups: [{ index: 1, files: ['a.ts'], findings: [] }],
});

afterEach(() => rmSync(logPathOf(branch), { force: true }));

describe('the review log of a branch', () => {
  it('is empty before the first review', () => {
    expect(readReviewLog(branch)).toEqual([]);
  });

  it('reads back what a review wrote', () => {
    writeReviewLog(branch, [run('t1')]);
    expect(readReviewLog(branch)).toEqual([run('t1')]);
  });

  it('holds the last write alone', () => {
    writeReviewLog(branch, [run('t1'), run('t2')]);
    writeReviewLog(branch, [run('t3')]);
    expect(readReviewLog(branch)).toEqual([run('t3')]);
  });
});

describe('logPathOf', () => {
  it('gives each branch a file of its own', () => {
    expect(logPathOf('claude/draws')).not.toBe(logPathOf('claude-draws'));
  });

  it('puts the file of a branch with a slash in the folder itself (edge case)', () => {
    expect(dirname(logPathOf('claude/draws'))).toBe(dirname(logPathOf('main')));
  });
});
