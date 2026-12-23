import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupFiles, isReviewed, NOT_REVIEWED, parseNumstat } from './fileGroups.mjs';

const pathsOf = (groups) => groups.map((group) => group.map(({ path }) => path).join(' '));

describe('groupFiles', () => {
  it('keeps a small change in one group', () => {
    const files = [
      { path: 'b/two.ts', lines: 20 },
      { path: 'a/one.ts', lines: 10 },
    ];
    expect(pathsOf(groupFiles(files))).toEqual(['a/one.ts b/two.ts']);
  });

  it('splits a large change into neighbouring files of about the same size', () => {
    const files = ['a/1.ts', 'a/2.ts', 'b/1.ts', 'c/1.ts'].map((path) => ({ path, lines: 300 }));
    expect(pathsOf(groupFiles(files))).toEqual(['a/1.ts a/2.ts', 'b/1.ts c/1.ts']);
  });

  it('keeps a file beside its tests, whatever their size', () => {
    const files = ['a/big.edge.test.ts', 'a/big.test.ts', 'a/big.ts', 'a/other.ts'].map((path) => ({
      path,
      lines: 900,
    }));
    expect(pathsOf(groupFiles(files))).toEqual(['a/big.edge.test.ts a/big.test.ts a/big.ts', 'a/other.ts']);
  });

  it('makes larger groups of a very large change, not more of them (edge case)', () => {
    const files = Array.from({ length: 41 }, (_, index) => ({ path: `folder${index}/a.ts`, lines: 1000 }));
    const groups = groupFiles(files);
    expect(groups).toHaveLength(6);
    expect(new Set(groups.flat()).size).toBe(41);
  });

  it('puts a file with no changed line in a group too (edge case)', () => {
    const empty = { path: 'b/empty.ts', lines: 0 };
    expect(groupFiles([empty])).toEqual([[empty]]);
    expect(pathsOf(groupFiles([{ path: 'a/1.ts', lines: 9 }, empty]))).toEqual(['a/1.ts b/empty.ts']);
  });

  it('gives no group for no file (edge case)', () => {
    expect(groupFiles([])).toEqual([]);
  });
});

describe('parseNumstat', () => {
  it('adds the added and the removed lines of each file, and leaves out a binary file', () => {
    expect(parseNumstat('12\t3\ta/one.ts\n-\t-\tb/image.png\n0\t9\tc/gone.ts')).toEqual([
      { path: 'a/one.ts', lines: 15 },
      { path: 'c/gone.ts', lines: 9 },
    ]);
  });

  it('gives no file for an empty diff (edge case)', () => {
    expect(parseNumstat('')).toEqual([]);
  });
});

describe('isReviewed', () => {
  const bar = readFileSync(new URL('../../REVIEW.md', import.meta.url), 'utf8');

  it.each(NOT_REVIEWED)('leaves out %s, which REVIEW.md names as one to skip', (path) => {
    expect(bar.split('## What to skip')[1].split('\n## ')[0]).toContain(`\`${path}\``);
    expect(isReviewed(path)).toBe(false);
  });

  it('leaves out a generated file, and keeps the script that writes it', () => {
    expect(isReviewed('packages/a/src/classList.generated.ts')).toBe(false);
    expect(isReviewed('packages/a/tests/skyMaterials.generated.json')).toBe(false);
    expect(isReviewed('scripts/generatedFile.mjs')).toBe(true);
  });

  it('leaves out each file of a skipped folder', () => {
    expect(isReviewed('scripts/vendor-godot-demos/text-resources/a/b.tres')).toBe(false);
  });

  it('keeps a file whose path only starts the same (edge case)', () => {
    expect(isReviewed('pnpm-lock.yaml.test.ts')).toBe(true);
    expect(isReviewed('.claude/rules.md')).toBe(true);
  });
});
