import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { logPathOf, readJson, readReviewLog, writeJson, writeReviewLog } from './reviewLogFile.mjs';

const branch = `test/review-log-${process.pid}`;
const review = (commit) => ({
  base: 'b1',
  commit,
  files: [{ path: 'a.ts', edit: '1..2' }],
  findings: [],
});

afterEach(() => rmSync(logPathOf(branch), { force: true }));

describe('the review log of a branch', () => {
  it('is empty before the first review', () => {
    expect(readReviewLog(branch)).toEqual([]);
  });

  it('reads back what a review wrote', () => {
    writeReviewLog(branch, [review('c1')]);
    expect(readReviewLog(branch)).toEqual([review('c1')]);
  });

  it('names the file of a log that does not read', () => {
    writeReviewLog(branch, []);
    writeFileSync(logPathOf(branch), '[{ "base":');
    expect(() => readReviewLog(branch)).toThrow(logPathOf(branch));
  });

  it('leaves no other file beside the log', () => {
    writeReviewLog(branch, [review('c1')]);
    const log = logPathOf(branch);
    const written = readdirSync(dirname(log)).filter((name) => name.startsWith(basename(log)));
    expect(written).toEqual([basename(log)]);
  });

  it('holds the last write alone', () => {
    writeReviewLog(branch, [review('c1'), review('c2')]);
    writeReviewLog(branch, [review('c3')]);
    expect(readReviewLog(branch)).toEqual([review('c3')]);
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

describe('readJson and writeJson', () => {
  const path = join(dirname(logPathOf(branch)), `test-json-${process.pid}`, 'value.json');
  afterEach(() => rmSync(dirname(path), { recursive: true, force: true }));

  it('reads back the value that a write left, in a folder the write made', () => {
    writeJson(path, { groups: [1, 2] });
    expect(readJson(path, 'a round')).toEqual({ groups: [1, 2] });
  });

  it('reads nothing where no file is (edge case)', () => {
    expect(readJson(path, 'a round')).toBeUndefined();
  });

  it('names the content and the file of a value that does not read', () => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '{ "groups":');
    expect(() => readJson(path, 'a round')).toThrow(`expected the JSON of a round in ${path}`);
  });
});
