import { describe, expect, it } from 'vitest';
import { localFindings, logWith, lostFindingOf, runsOf, unreviewedFiles } from './reviewLog.mjs';

const RUN = {
  tree: 't1',
  base: '1148492273aa98b9b7e29a0cc4be45e21fa7f7d5',
  commit: '0292412aba20edaad97f87a4e85ecff6825136b1',
};
const finding = (fields) => ({
  path: 'a/one.ts',
  line: 7,
  severity: 'nit',
  summary: 'It counts twice.',
  isOnAddedLine: true,
  ...fields,
});
const group = (index, files, findings = []) => ({ index, files, findings });

describe('logWith', () => {
  it('starts a run for new code, and adds a finished group to the run of the same code', () => {
    const first = logWith([], RUN, group(1, ['a/one.ts']));
    const both = logWith(first, RUN, group(2, ['b/two.ts']));
    expect(both).toEqual([{ ...RUN, groups: [group(1, ['a/one.ts']), group(2, ['b/two.ts'])] }]);
    expect(logWith(both, { ...RUN, tree: 't2' }, group(1, ['a/one.ts']))).toHaveLength(2);
  });

  it('gives a group that two commands reviewed at the same time a reference of its own each', () => {
    const twice = [1, 2, 1].reduce(
      (log, index) => logWith(log, RUN, group(index, ['a/one.ts'], [finding()])),
      []
    );
    expect(localFindings(twice).map(({ ref }) => ref.split('-')[2])).toEqual(['1.1', '2.1', '3.1']);
  });

  it('starts a run for the same code against another base: its diff is another one (edge case)', () => {
    const first = logWith([], RUN, group(1, ['a/one.ts']));
    expect(logWith(first, { ...RUN, base: 'b2' }, group(1, ['a/one.ts']))).toHaveLength(2);
  });
});

describe('unreviewedFiles', () => {
  const log = logWith([], RUN, group(1, ['a/one.ts']));

  it('gives the files no finished review of this code read', () => {
    expect(unreviewedFiles(log, RUN, ['a/one.ts', 'b/two.ts'])).toEqual(['b/two.ts']);
  });

  it('gives every file when the log is for other code', () => {
    expect(unreviewedFiles(log, { ...RUN, tree: 't2' }, ['a/one.ts'])).toEqual(['a/one.ts']);
  });

  it('gives no file for a change with no text file (edge case)', () => {
    expect(unreviewedFiles([], RUN, [])).toEqual([]);
  });
});

describe('runsOf', () => {
  const log = logWith([], RUN, group(1, ['a/one.ts'], [finding()]));

  it('gives the run of this exact code, under the commit of its first review', () => {
    expect(runsOf(log, { ...RUN, commit: 'amended' })).toEqual(log);
  });

  it('gives none for the same tree against another base', () => {
    expect(runsOf(log, { ...RUN, base: 'b2' })).toEqual([]);
  });

  it('gives none for an empty log (edge case)', () => {
    expect(runsOf([], RUN)).toEqual([]);
  });
});

describe('localFindings', () => {
  const findings = [finding(), finding({ line: 9, severity: 'important', isOnAddedLine: false })];

  it('gives each finding of every run its reference, its place and the commit the review read', () => {
    const log = logWith(
      logWith([], RUN, group(2, ['a/one.ts'], findings)),
      { ...RUN, tree: 't2' },
      group(1, [])
    );
    expect(localFindings(log)).toEqual([
      {
        ref: '0292412a-11484922-2.1',
        author: 'the local review',
        place: 'a/one.ts:7',
        commit: RUN.commit,
        isOnAddedLine: true,
        needsRow: false,
        summary: 'It counts twice.',
      },
      expect.objectContaining({ ref: '0292412a-11484922-2.2', place: 'a/one.ts:9', isOnAddedLine: false }),
    ]);
  });

  it('gives two reviews of one commit against two bases references of their own', () => {
    const other = { ...RUN, base: 'b2b2b2b2b2' };
    const log = [RUN, other].reduce((runs, code) => logWith(runs, code, group(1, [], [finding()])), []);
    expect(new Set(localFindings(log).map(({ ref }) => ref)).size).toBe(2);
  });

  it('places a finding with no line on its file (edge case)', () => {
    const log = logWith([], RUN, group(1, ['a/one.ts'], [finding({ line: null })]));
    expect(localFindings(log)[0].place).toBe('a/one.ts');
  });

  it.each([
    ['important', true],
    ['pre_existing', true],
    ['nit', false],
  ])('says whether a finding needs a row: %s, %s', (severity, needsRow) => {
    const log = logWith([], RUN, group(1, ['a/one.ts'], [finding({ severity })]));
    expect(localFindings(log)[0].needsRow).toBe(needsRow);
  });
});

describe('lostFindingOf', () => {
  it('reads the commit a local review read from the reference of its finding', () => {
    expect(lostFindingOf([], '0292412a-11484922-2.3')).toEqual({
      ref: '0292412a-11484922-2.3',
      commit: '0292412a',
    });
  });

  it('gives none for a run the log holds, which has each finding itself', () => {
    const log = logWith([], RUN, group(2, ['a/one.ts'], [finding()]));
    expect(lostFindingOf(log, '0292412a-11484922-2.9')).toBeUndefined();
    expect(lostFindingOf(log, '0292412a-b2b2b2b2-2.9')).toBeDefined();
  });

  it.each(['4985001866', '0292412a', '0292412a-2.3', 'local'])('refuses %s', (ref) => {
    expect(lostFindingOf([], ref)).toBeUndefined();
  });
});
