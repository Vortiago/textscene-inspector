import { describe, expect, it } from 'vitest';
import { logWith } from '../review-local/reviewLog.mjs';
import { reviewRecord, reviewRecordReport } from './reviewRecord.mjs';
import { stateTables } from './stateTables.mjs';

const CODE = { tree: 't2', base: 'b1', commit: '46cbf032aaaa' };

const nit = (summary) => ({ path: 'a.ts', line: 3, severity: 'nit', summary, isOnAddedLine: true });
const important = { ...nit('It leaks.'), severity: 'important' };

/** A log of one review of `code` that read `a.ts`. */
const logOf = (code, findings) => logWith([], code, { index: 1, files: ['a.ts'], findings });

const TABLES = (rows = []) =>
  stateTables(
    [
      '## Family',
      '| Case | Source | Covered by |',
      '| a | a.cpp:1 | does not apply: a |',
      '## Review findings',
      '| Comment | Finding | Kind | Outcome | Proof |',
      ...rows,
      '## Checks',
      '| Kind | Check |',
    ].join('\n')
  );

const recordOf = ({ rows, log, githubFindings = [] }) =>
  reviewRecord({
    tables: TABLES(rows),
    githubFindings,
    log,
    reviewed: { code: CODE, files: [{ path: 'a.ts' }, { path: 'b.ts' }] },
    facts: { passedCases: new Map(), isLaterCommit: () => true },
  });

describe('reviewRecord', () => {
  it('gives the changed files that no local review of the head read', () => {
    expect(recordOf({ log: logOf(CODE, []) }).unreviewed).toEqual(['b.ts']);
    expect(recordOf({ log: logOf({ ...CODE, tree: 't1' }, []) }).unreviewed).toEqual(['a.ts', 'b.ts']);
  });

  it('asks a row for the findings of GitHub and for the important ones of every local review', () => {
    const githubFindings = [{ ref: '11', author: 'claude[bot]', place: 'a.ts:1', needsRow: true }];
    const log = logOf({ ...CODE, tree: 't1' }, [important, nit('A typo.')]);
    expect(recordOf({ log, githubFindings }).faults).toEqual([
      'No row for 11, claude[bot] at a.ts:1.',
      'No row for 46cbf032-1.1, the local review at a.ts:3.',
    ]);
  });

  it('gives the nits of the head that have no row, and none of an older commit', () => {
    const rows = ['| 46cbf032-1.1 | A typo. | text | fixed | 46cbf032 |'];
    const { nitsWithNoRow } = recordOf({ rows, log: logOf(CODE, [nit('A typo.'), nit('A long name.')]) });
    expect(nitsWithNoRow.map(({ summary }) => summary)).toEqual(['A long name.']);
    expect(recordOf({ log: logOf({ ...CODE, tree: 't1' }, [nit('A typo.')]) }).nitsWithNoRow).toEqual([]);
  });
});

describe('reviewRecordReport', () => {
  it('lists what is open, and each repeated kind with its check', () => {
    const report = reviewRecordReport({
      unreviewed: ['b.ts'],
      nitsWithNoRow: [{ ref: '46cbf032-1.2', place: 'a.ts:3', summary: 'A long name.' }],
      repeated: [
        { kind: 'memory', refs: ['1', '2'], check: '`a.test.ts > a`' },
        { kind: 'text', refs: ['3', '4', '5'] },
      ],
      faults: ['11: no review finding has this reference.'],
    });
    expect(report).toContain('## Changed files with no local review of the head (1)\n\n- `b.ts`\n');
    expect(report).toContain('- 46cbf032-1.2 `a.ts:3` A long name.');
    expect(report).toContain(
      '- memory: 2 findings, checked by `a.test.ts > a`\n- text: 3 findings, checked by nothing'
    );
    expect(report).toContain(
      '## Faults of the tables below (1)\n\n- 11: no review finding has this reference.'
    );
  });
});
