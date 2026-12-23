import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { logPathOf, readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import {
  readAnswer,
  readRound,
  removeAnswer,
  removeRound,
  waitingAnswers,
  writeRound,
} from './reviewRound.mjs';

const branch = `test/review-round-${process.pid}`;
const code = { tree: 't1', base: 'b1', commit: 'c1' };
const group = (path) => [{ path, lines: 2, edit: '1..2', from: 'b1' }];
const promptOf = ([{ path }], answer) => `Review ${path} into ${answer}.`;
const write = (...paths) => writeRound(branch, code, paths.map(group), promptOf);

afterEach(() => {
  removeRound(branch);
  rmSync(logPathOf(branch), { force: true });
});

describe('the round of a branch', () => {
  it('reads back the code and the files of each group it wrote', () => {
    const round = write('a.ts', 'b.ts');
    expect(readRound(branch)).toEqual(round);
    expect(round.code).toEqual(code);
    expect(round.groups.map(({ files }) => files[0].path)).toEqual(['a.ts', 'b.ts']);
  });

  it('writes the prompt of each group in a file of its own, which names its answer file', () => {
    const { groups } = write('a.ts', 'b.ts');
    expect(groups.map(({ prompt }) => readFileSync(prompt, 'utf8'))).toEqual(
      groups.map(({ files, answer }) => promptOf(files, answer))
    );
    expect(new Set(groups.map(({ answer }) => answer)).size).toBe(2);
  });

  it('replaces the prompts and the answers of an earlier round', () => {
    const [earlier] = write('a.ts', 'b.ts').groups;
    writeFileSync(earlier.answer, 'An old review.');
    write('c.ts');
    expect(readRound(branch).groups).toHaveLength(1);
    expect(existsSync(earlier.answer)).toBe(false);
  });

  it('names the answer files of each round apart, so a late answer of an earlier round is none of a later one', () => {
    const [earlier] = write('a.ts').groups;
    const [later] = write('a.ts').groups;
    writeFileSync(earlier.answer, 'REVIEW.md: applied\n\n[]');
    expect(later.answer).not.toBe(earlier.answer);
    expect(readAnswer(later)).toBeUndefined();
  });

  it('asks for the prompts first when no round is written', () => {
    expect(() => readRound(branch)).toThrow('run `pnpm review:local --prompts` first');
  });

  it('is gone once removed, with its prompts', () => {
    const [{ prompt }] = write('a.ts').groups;
    removeRound(branch);
    expect(existsSync(dirname(prompt))).toBe(false);
  });

  it('leaves the log of the branch, which holds the answers already read, as each round is replaced or removed', () => {
    const log = [{ base: 'b1', commit: 'c1', files: [], findings: [] }];
    writeReviewLog(branch, log);
    write('a.ts');
    write('b.ts');
    removeRound(branch);
    expect(readReviewLog(branch)).toEqual(log);
  });

  it('keeps its files in a folder of the branch, beside its log (edge case: a slash in the name)', () => {
    const [{ prompt }] = write('a.ts').groups;
    expect(dirname(dirname(prompt))).toBe(dirname(logPathOf(branch)));
    expect(basename(dirname(prompt))).toMatch(/^test%2Freview-round-\d+\.round$/);
  });
});

describe('waitingAnswers', () => {
  const isLogged = () => false;

  it('gives each saved answer of the tree that no log holds yet, which a new round would remove', () => {
    const [saved, unsaved] = write('a.ts', 'b.ts').groups;
    writeFileSync(saved.answer, 'REVIEW.md: applied');
    expect(waitingAnswers(branch, code.tree, isLogged)).toEqual([saved.answer]);
    expect(unsaved.answer).not.toBe(saved.answer);
  });

  it('gives no answer that the log holds already', () => {
    const [saved] = write('a.ts').groups;
    writeFileSync(saved.answer, 'REVIEW.md: applied');
    expect(waitingAnswers(branch, code.tree, (group) => group.answer === saved.answer)).toEqual([]);
  });

  it('gives none for a round of another tree, whose answers no log can take (edge case)', () => {
    const [saved] = write('a.ts').groups;
    writeFileSync(saved.answer, 'REVIEW.md: applied');
    expect(waitingAnswers(branch, 't2', isLogged)).toEqual([]);
  });

  it('gives none where no round is written (edge case)', () => {
    expect(waitingAnswers(branch, code.tree, isLogged)).toEqual([]);
  });
});

describe('readAnswer', () => {
  it('reads the answer saved beside the prompt of a group', () => {
    const [written] = write('a.ts').groups;
    writeFileSync(written.answer, 'No finding.\n\n[]');
    expect(readAnswer(written)).toBe('No finding.\n\n[]');
  });

  it('reads nothing once a refused answer is removed, and keeps the prompt for a new subagent', () => {
    const [written] = write('a.ts').groups;
    writeFileSync(written.answer, 'REVIEW.md: not read');
    removeAnswer(written);
    expect(readAnswer(written)).toBeUndefined();
    expect(existsSync(written.prompt)).toBe(true);
  });

  it('removes no file where no answer is saved (edge case)', () => {
    const round = write('a.ts');
    removeAnswer(round.groups[0]);
    expect(existsSync(round.groups[0].prompt)).toBe(true);
    expect(readRound(branch)).toEqual(round);
  });

  it('reads nothing while the subagent has not saved its answer (edge case)', () => {
    const [written] = write('a.ts').groups;
    expect(readAnswer(written)).toBeUndefined();
  });
});
