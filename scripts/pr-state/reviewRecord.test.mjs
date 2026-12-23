import { describe, expect, it } from 'vitest';
import { localFindings } from '../review-local/reviewLog.mjs';
import { reviewGaps, reviewRecord, reviewRecordReport } from './reviewRecord.mjs';
import { stateTables } from './stateTables.mjs';
import { stateText } from './stateText.testkit.mjs';

const A = { path: 'a.ts', edit: '1..2' };
const B = { path: 'b.ts', edit: '1..2' };
/** `a.ts` as a review read it before the last commit changed it. */
const OLD_A = { ...A, edit: '1..1' };

const nit = (summary) => ({ path: 'a.ts', line: 3, severity: 'nit', summary, isOnChangedLine: true });
const important = { ...nit('It leaks.'), severity: 'important' };

/** A log of one review that read `file`. */
const logOf = (file, findings) => [{ base: 'b1', commit: '46cbf032aaaa', files: [file], findings }];

const FAMILY = ['| a | a.cpp:1 | does not apply: a |'];

const FACTS = {
  passedCases: new Map(),
  testFaults: [],
  isKnownCommit: () => true,
  isInHistory: () => true,
  isLaterCommit: () => true,
  isOnChangedLine: () => true,
};

const recordOf = ({ rows, log, githubFindings = [] }) =>
  reviewRecord({
    tables: stateTables(stateText({ family: FAMILY, findings: rows })),
    githubFindings,
    log,
    files: [A, B],
    facts: FACTS,
  });

describe('reviewRecord', () => {
  it('gives the changed files whose present text no local review read', () => {
    expect(recordOf({ log: logOf(A, []) }).unreviewed).toEqual(['b.ts']);
    expect(recordOf({ log: logOf(OLD_A, []) }).unreviewed).toEqual(['a.ts', 'b.ts']);
  });

  it('asks a row for the findings of GitHub and for the important ones of every local review', () => {
    const githubFindings = [{ ref: '11', author: 'claude[bot]', place: 'a.ts:1', needsRow: true }];
    const log = logOf(OLD_A, [important, nit('A typo.')]);
    expect(recordOf({ log, githubFindings }).faults).toEqual([
      'No row for 11, claude[bot] at a.ts:1.',
      `No row for ${localFindings(log)[0].ref}, the local review at a.ts:3.`,
    ]);
  });

  it('gives the nits that have no row, also after a commit changed their file', () => {
    const log = logOf(A, [nit('A typo.'), nit('A long name.')]);
    const rows = [`| ${localFindings(log)[0].ref} | A typo. | text | fixed | 46cbf032 |`];
    const { nitsWithNoRow } = recordOf({ rows, log });
    expect(nitsWithNoRow.map(({ summary }) => summary)).toEqual(['A long name.']);
    expect(recordOf({ log: logOf(OLD_A, [nit('A typo.')]) }).nitsWithNoRow).toHaveLength(1);
  });

  it('gives a nit on a file that its review did not read (edge case)', () => {
    const log = logOf(A, [{ ...nit('A typo.'), path: 'caller.ts' }]);
    expect(recordOf({ log }).nitsWithNoRow.map(({ place }) => place)).toEqual(['caller.ts:3']);
  });
});

describe('reviewRecordReport', () => {
  it('lists what is open, and each repeated kind with its check', () => {
    const report = reviewRecordReport({
      unreviewed: ['b.ts'],
      nitsWithNoRow: [
        { ref: '46cbf032-b1-1.2', place: 'a.ts:3', summary: 'It reads twice,\ne.g. a.ts.\nFix: read once.' },
      ],
      repeated: [
        { kind: 'memory', count: 2, check: '`a.test.ts > a`' },
        { kind: 'text', count: 3 },
      ],
      faults: ['11: no review finding has this reference.'],
    });
    expect(report).toContain('## Changed files with no local review of their present text (1)\n\n- `b.ts`\n');
    expect(report).toContain('- 46cbf032-b1-1.2 `a.ts:3` It reads twice, e.g. a.ts.\n');
    expect(report).toContain(
      '- memory: 2 findings, checked by `a.test.ts > a`\n- text: 3 findings, checked by nothing'
    );
    expect(report).toContain(
      '## Faults of the tables below (1)\n\n- 11: no review finding has this reference.'
    );
  });
});

describe('reviewGaps', () => {
  const RECORD = { unreviewed: [], faults: [] };
  const CHANGE = {
    head: { sha: '46cbf032' },
    base: { ref: 'origin/main' },
    hasUncommittedChanges: false,
    pullRequest: { headSha: '46cbf032', baseBranch: 'main' },
  };

  it('gives none for a head that is pushed, reviewed and answered', () => {
    expect(reviewGaps(RECORD, CHANGE)).toEqual([]);
  });

  it.each([
    ['a file no local review read', { unreviewed: ['a.ts'] }, {}, 'run `pnpm review:local`'],
    ['a fault of a table', { faults: ['11: no row.'] }, {}, 'The tables of the state file'],
    ['an edit in the working tree', {}, { hasUncommittedChanges: true }, 'commit or stash first'],
    ['a fix that is not on GitHub', {}, { head: { sha: 'c1' } }, 'Push or pull first'],
    ['a review of another diff', {}, { base: { ref: 'origin/parent' } }, 'pass `--base origin/main`'],
    [
      'a branch whose name ends in the base',
      {},
      { base: { ref: 'origin/topic/main' } },
      'pass `--base origin/main`',
    ],
  ])('gives %s', (_, record, change, text) => {
    expect(reviewGaps({ ...RECORD, ...record }, { ...CHANGE, ...change })).toEqual([
      expect.stringContaining(text),
    ]);
  });

  it('gives every gap at once', () => {
    const gaps = reviewGaps(
      { unreviewed: ['a.ts'], faults: ['11'] },
      { ...CHANGE, hasUncommittedChanges: true }
    );
    expect(gaps).toHaveLength(3);
  });
});
