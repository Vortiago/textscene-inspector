import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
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

  it('names the file of a log that does not read', () => {
    writeReviewLog(branch, []);
    writeFileSync(logPathOf(branch), '[{ "tree":');
    expect(() => readReviewLog(branch)).toThrow(logPathOf(branch));
  });

  it('leaves no other file beside the log', () => {
    writeReviewLog(branch, [run('t1')]);
    const log = logPathOf(branch);
    const written = readdirSync(dirname(log)).filter((name) => name.startsWith(basename(log)));
    expect(written).toEqual([basename(log)]);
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

  it('gives a detached HEAD none, since every change on one would share it', () => {
    expect(() => logPathOf('HEAD')).toThrow('expected a branch to be checked out');
  });

  it('puts the file of a branch with a slash in the folder itself (edge case)', () => {
    expect(dirname(logPathOf('claude/draws'))).toBe(dirname(logPathOf('main')));
  });
});
