import { describe, expect, it } from 'vitest';
import { localFindings, lostFindingOf, reviewOf, reviewsOf, unreviewedFiles } from './reviewLog.mjs';

const ONE = { path: 'a/one.ts', edit: '1..2' };
const TWO = { path: 'b/two.ts', edit: '1..2' };

const finding = (fields) => ({
  path: 'a/one.ts',
  line: 7,
  severity: 'nit',
  summary: 'It counts twice.',
  isOnChangedLine: true,
  ...fields,
});

const review = (fields) => ({
  base: '1148492273aa98b9b7e29a0cc4be45e21fa7f7d5',
  commit: '0292412aba20edaad97f87a4e85ecff6825136b1',
  files: [ONE],
  findings: [finding()],
  ...fields,
});

describe('reviewOf', () => {
  it('keeps the path and the edit of each file, and marks each finding on a changed line', () => {
    const reported = [7, 9].map((line) => ({
      path: 'a/one.ts',
      line,
      severity: 'nit',
      summary: 'It counts twice.',
    }));
    const session = {
      code: { base: 'b1', commit: 'c1', tree: 't1' },
      isOnChangedLine: ({ line }) => line === 7,
    };
    expect(reviewOf([{ ...ONE, lines: 3, from: 'b1' }], reported, session)).toEqual({
      base: 'b1',
      commit: 'c1',
      files: [ONE],
      findings: [finding({ line: 7 }), finding({ line: 9, isOnChangedLine: false })],
    });
  });

  it('gives a review with no finding that still counts its files as read (edge case)', () => {
    const session = { code: { base: 'b1', commit: 'c1' }, isOnChangedLine: () => true };
    expect(unreviewedFiles([reviewOf([ONE], [], session)], [ONE])).toEqual([]);
  });
});

describe('unreviewedFiles', () => {
  it('gives the files that no finished review read', () => {
    expect(unreviewedFiles([review()], [ONE, TWO])).toEqual([TWO]);
  });

  it('gives a file that changed since its review, and not the ones a fix left alone', () => {
    const fixed = { ...ONE, edit: '1..3' };
    expect(unreviewedFiles([review({ files: [ONE, TWO] })], [fixed, TWO])).toEqual([fixed]);
  });

  it('gives a file whose content before the change is another one: its diff is new too', () => {
    const rebased = { ...ONE, edit: '0..2' };
    expect(unreviewedFiles([review()], [rebased])).toEqual([rebased]);
  });

  it('leaves out a file whose first text and each fix since a review read', () => {
    const fixes = ['2..3', '3..4'].map((edit) => review({ files: [{ ...ONE, edit }] }));
    const fixed = { ...ONE, edit: '1..4' };
    expect(unreviewedFiles([review(), ...fixes], [fixed])).toEqual([]);
    expect(unreviewedFiles([review(), fixes[1]], [fixed])).toEqual([fixed]);
    expect(unreviewedFiles(fixes, [fixed])).toEqual([fixed]);
  });

  it('gives every file for an empty log, and none for a change with no text file (edge case)', () => {
    expect(unreviewedFiles([], [ONE])).toEqual([ONE]);
    expect(unreviewedFiles([], [])).toEqual([]);
  });
});

describe('reviewsOf', () => {
  const fix = review({ commit: '46cbf032', files: [{ ...ONE, edit: '2..3' }] });

  it('gives the review of the first text, then the one of each fix', () => {
    const log = [review(), fix, review({ files: [TWO] })];
    expect(reviewsOf(log, { ...ONE, edit: '1..4' })).toEqual([review(), fix]);
  });

  it('gives none for a file with no review, or with another text before the change', () => {
    expect(reviewsOf([review()], TWO)).toEqual([]);
    expect(reviewsOf([review(), fix], { ...ONE, edit: '0..4' })).toEqual([]);
  });
});

describe('localFindings', () => {
  it('gives each finding of every review its reference, its place and the commit the review read', () => {
    const important = finding({ line: 9, severity: 'important', isOnChangedLine: false });
    expect(localFindings([review(), review({ files: [TWO], findings: [important] })])).toEqual([
      {
        ref: expect.stringMatching(/^0292412a-11484922-[0-9a-f]{8}$/),
        author: 'the local review',
        place: 'a/one.ts:7',
        commit: '0292412aba20edaad97f87a4e85ecff6825136b1',
        isOnChangedLine: true,
        isPreExisting: false,
        isNit: true,
        needsRow: false,
        severity: 'nit',
        summary: 'It counts twice.',
      },
      expect.objectContaining({ place: 'a/one.ts:9', isOnChangedLine: false }),
    ]);
  });

  it('gives two reviews of one commit against two bases references of their own', () => {
    const log = [review(), review({ base: 'b2b2b2b2b2' })];
    expect(new Set(localFindings(log).map(({ ref }) => ref)).size).toBe(2);
  });

  it('names a finding by what it says, not by its place in the log, which a lost log starts again', () => {
    const refsOf = (...findings) => localFindings([review({ findings })]).map(({ ref }) => ref);
    const other = finding({ summary: 'It keeps a scene.' });
    const [first, second] = refsOf(finding(), other);
    expect(refsOf(other, finding())).toEqual([second, first]);
    expect(first).not.toBe(second);
  });

  it('places a finding with no line on its file (edge case)', () => {
    expect(localFindings([review({ findings: [finding({ line: null })] })])[0].place).toBe('a/one.ts');
  });

  it.each([
    ['important', { needsRow: true, isPreExisting: false, isNit: false }],
    ['pre_existing', { needsRow: true, isPreExisting: true }],
    ['nit', { needsRow: false, isPreExisting: false, isNit: true }],
  ])(
    'says of the severity %s whether it needs a row, whether main has the fault and whether it is a nit',
    (severity, fields) => {
      expect(localFindings([review({ findings: [finding({ severity })] })])[0]).toMatchObject(fields);
    }
  );
});

describe('lostFindingOf', () => {
  it('reads the commit a local review read from the reference of its finding', () => {
    const [{ ref }] = localFindings([review()]);
    expect(lostFindingOf(ref)).toEqual({ ref, commit: '0292412a' });
  });

  it.each(['4985001866', '0292412a', '0292412a-11484922-2.3', 'local'])('refuses %s', (ref) => {
    expect(lostFindingOf(ref)).toBeUndefined();
  });
});
