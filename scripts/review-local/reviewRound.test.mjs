import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { readAnswer, readRound, removeRound, roundPathOf, saveRound, writeRound } from './reviewRound.mjs';

const branch = `test/review-round-${process.pid}`;
const code = { tree: 't1', base: 'b1', commit: 'c1' };
const group = (path) => ({
  files: [{ path, lines: 2, edit: '1..2', from: 'b1' }],
  prompt: `Review ${path}.`,
});

afterEach(() => removeRound(branch));

describe('the round of a branch', () => {
  it('reads back the code and the files of each group it wrote', () => {
    const round = writeRound(branch, code, [group('a.ts'), group('b.ts')]);
    expect(readRound(branch)).toEqual(round);
    expect(round.code).toEqual(code);
    expect(round.groups.map(({ files }) => files[0].path)).toEqual(['a.ts', 'b.ts']);
  });

  it('writes the prompt of each group in a file of its own', () => {
    const { groups } = writeRound(branch, code, [group('a.ts'), group('b.ts')]);
    expect(groups.map(({ prompt }) => readFileSync(prompt, 'utf8'))).toEqual([
      'Review a.ts.',
      'Review b.ts.',
    ]);
  });

  it('replaces the prompts and the answers of an earlier round', () => {
    const [earlier] = writeRound(branch, code, [group('a.ts'), group('b.ts')]).groups;
    writeFileSync(earlier.answer, 'An old review.');
    writeRound(branch, code, [group('c.ts')]);
    expect(readRound(branch).groups).toHaveLength(1);
    expect(existsSync(earlier.answer)).toBe(false);
  });

  it('keeps the groups that a later save names, and no other', () => {
    const round = writeRound(branch, code, [group('a.ts'), group('b.ts')]);
    saveRound(branch, { ...round, groups: round.groups.slice(1) });
    expect(readRound(branch).groups.map(({ files }) => files[0].path)).toEqual(['b.ts']);
  });

  it('asks for the prompts first when no round is written', () => {
    expect(() => readRound(branch)).toThrow('run `pnpm review:local --prompts` first');
  });

  it('is gone once removed, with its prompts', () => {
    writeRound(branch, code, [group('a.ts')]);
    removeRound(branch);
    expect(existsSync(roundPathOf(branch))).toBe(false);
  });
});

describe('readAnswer', () => {
  it('reads the answer saved beside the prompt of a group', () => {
    const [written] = writeRound(branch, code, [group('a.ts')]).groups;
    writeFileSync(written.answer, 'No finding.\n\n[]');
    expect(readAnswer(written)).toBe('No finding.\n\n[]');
  });

  it('names the prompt and the file to save when an answer is missing', () => {
    const [written] = writeRound(branch, code, [group('a.ts')]).groups;
    expect(() => readAnswer(written)).toThrow(
      `save the last message of the subagent of ${written.prompt} in ${written.answer}`
    );
  });
});

describe('roundPathOf', () => {
  it('gives each branch a folder of its own, beside its log', () => {
    expect(roundPathOf('claude/draws')).not.toBe(roundPathOf('claude-draws'));
    expect(roundPathOf('claude/draws')).toMatch(/\.review-local\/claude%2Fdraws\.round$/);
  });
});
