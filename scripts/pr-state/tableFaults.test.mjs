import { describe, expect, it } from 'vitest';
import { localFindings } from '../review-local/reviewLog.mjs';
import { stateTables } from './stateTables.mjs';
import { stateText } from './stateText.testkit.mjs';
import { repeatedKinds, tableFaults } from './tableFaults.mjs';

const NESTED = '`a/nested.test.ts > a render inside a render`';

const FAMILY_ROW = `| the outer draw | WebGLRenderer.js:2171 | ${NESTED} |`;

const finding = (ref, fields = {}) => ({
  ref,
  author: 'claude[bot]',
  place: 'a/draw.ts:7',
  commit: 'c1',
  isOnGitHub: true,
  lines: null,
  needsRow: true,
  ...fields,
});

/** A line that the change left alone. */
const OLD_LINE = { path: 'a/draw.ts', first: 7, last: 7 };

const FACTS = {
  isOnChangedLine: ({ lines }) => lines !== OLD_LINE,
  testFaults: [],
  passedCases: new Map([
    ['a/nested.test.ts', ['a render inside a render > keeps a', 'a render inside a render > keeps b']],
  ]),
  isKnownCommit: () => true,
  isInHistory: () => true,
  isChangedByPullRequest: () => true,
  isChangedSince: () => true,
  isLaterCommit: (commit, sha) => commit !== '46cbf032' && sha === '46cbf032',
  isLineOnMain: (path, line) => path === 'a/old.ts' && line <= 80,
  scripts: ['ref:diff', 'test:perf', 'perf:record', 'build'],
};

function faultsOf({ rows, comments = [], log = [], facts = {} }) {
  return tableFaults({
    tables: stateTables(stateText({ family: [FAMILY_ROW], ...rows })),
    githubFindings: comments,
    log,
    facts: { ...FACTS, ...facts },
  });
}

/** The faults of one finding, `11`, whose row ends in these cells. */
function faultsOfRow(cells, { comment = {}, facts } = {}) {
  return faultsOf({
    rows: { findings: [`| 11 | the outer draw is lost | nested render | ${cells} |`] },
    comments: [finding('11', comment)],
    facts,
  });
}

describe('the family table', () => {
  it('passes with a case a test covers, one that does not apply and one an issue owns', () => {
    const family = [
      FAMILY_ROW,
      '| a sky | sky.cpp:12 | does not apply: it draws alone |',
      '| a decal | d.cpp:3 | #1788 |',
    ];
    expect(faultsOf({ rows: { family } })).toEqual([]);
  });

  it('fails when the state file has none', () => {
    const tables = stateTables(stateText({}).replace('## Family', '## Cases'));
    const faults = tableFaults({ tables, githubFindings: [], log: [], facts: FACTS });
    expect(faults).toEqual(['No `## Family` table with the columns Case, Source, Covered by.']);
  });

  it('fails when it holds no case, and says what a change with no engine code writes', () => {
    const [fault] = faultsOf({ rows: { family: [] } });
    expect(fault).toContain('The `## Family` table holds no case');
    expect(fault).toContain('"does not apply: <reason>"');
  });

  it('gives the faults of the other rows beside one that does not read', () => {
    const family = ['| a sky | sky.cpp:12 |', '| a decal | d.cpp:3 | tested later |'];
    expect(faultsOf({ rows: { family } })).toEqual([
      expect.stringContaining('Expected 3 filled cells under `## Family`'),
      expect.stringContaining('"a decal" names no passed test'),
    ]);
  });

  it.each([
    ['a test that did not pass', '`a/nested.test.ts > another suite`'],
    ['a promise', 'tested later'],
    ['no reason', 'does not apply'],
  ])('fails on a case covered by %s', (_, coveredBy) => {
    const [fault] = faultsOf({ rows: { family: [`| a sky | sky.cpp:12 | ${coveredBy} |`] } });
    expect(fault).toContain('"a sky" names no passed test');
  });
});

it('gives each named test that failed or did not run', () => {
  const testFaults = ['a/nested.test.ts failed: a render inside a render > keeps c'];
  expect(faultsOf({ rows: {}, facts: { testFaults } })).toEqual(testFaults);
});

describe('the row of a review finding', () => {
  it('is missing for a comment the table leaves out, which the fault names by its place', () => {
    const comments = [finding('11', { url: 'https://github.com/o/r/pull/1#discussion_r11' })];
    expect(faultsOf({ rows: {}, comments })).toEqual([
      'No row for 11, claude[bot] at a/draw.ts:7. https://github.com/o/r/pull/1#discussion_r11',
    ]);
  });

  it('is not asked for a small finding of a local review', () => {
    expect(
      faultsOf({ rows: {}, comments: [finding('0292412a-11484922-9f86d081', { needsRow: false })] })
    ).toEqual([]);
  });

  it('fails when it names no finding of the pull request', () => {
    const findings = ['| 12 | a typo | nested render | fixed | 46cbf032 |'];
    expect(faultsOf({ rows: { findings } })).toEqual(['12: no review finding has this reference.']);
  });

  it('fails when two rows name one finding', () => {
    const row = '| 11 | the outer draw is lost | text | fixed | 46cbf032 |';
    const faults = faultsOf({ rows: { findings: [row, row] }, comments: [finding('11')] });
    expect(faults).toEqual(['11: the finding has a row already.']);
  });

  it('reads a local reference with no log left', () => {
    const findings = [
      '| 0292412a-11484922-9f86d081 | the outer draw is lost | nested render | fixed | 46cbf032 |',
    ];
    expect(faultsOf({ rows: { findings } })).toEqual([]);
  });

  it('fails when this clone does not hold the commit the reviewer read, and names it', () => {
    const facts = { isKnownCommit: () => false };
    expect(faultsOfRow('fixed | 46cbf032', { facts })).toEqual([
      '11: this clone does not hold c1, which the reviewer read: run `git fetch origin c1`.',
    ]);
  });

  it('fails when the branch no longer holds the commit the reviewer read, since no order tells its fix', () => {
    const facts = { isInHistory: () => false };
    expect(faultsOfRow('fixed | 46cbf032', { facts })).toEqual([
      '11: the branch no longer holds c1, which the reviewer read. A fix is a new commit: undo the amend or the rebase.',
    ]);
  });

  it('is missing for a finding of the log whose reference the table mistypes', () => {
    const findings = ['| 0292412a-11484922-00000000 | a scene is kept | memory | fixed | 46cbf032 |'];
    const kept = { path: 'a/map.ts', line: 3, severity: 'important', summary: 'It keeps a scene.' };
    const log = [{ base: '1148492273aa', commit: '0292412aba20', files: [], findings: [kept] }];
    expect(faultsOf({ rows: { findings }, log })).toEqual([
      expect.stringMatching(/^No row for 0292412a-11484922-[0-9a-f]{8}, the local review at a\/map\.ts:3\./),
    ]);
  });

  it('says how to start again when a new branch has the name and the log of an old one', () => {
    const kept = { path: 'a/map.ts', line: 3, severity: 'important', summary: 'It keeps a scene.' };
    const log = [{ base: '1148492273aa', commit: '0292412aba20', files: [], findings: [kept] }];
    const [ref] = localFindings(log).map((logged) => logged.ref);
    const facts = { isInHistory: () => false };
    const fault = [
      `${ref}: the branch no longer holds 0292412aba20, which the reviewer read. A fix is a new commit: undo the amend or the rebase. If the branch is a new one with an old name, delete its log in \`.review-local/\`.`,
    ];
    expect(faultsOf({ rows: { findings: [] }, log, facts })).toEqual(fault);
    const findings = [`| ${ref} | a scene is kept | memory | fixed | 46cbf032 |`];
    expect(faultsOf({ rows: { findings }, log, facts })).toEqual(fault);
  });

  it('reads a local reference whose commit an amend took away', () => {
    const findings = [
      '| 0292412a-11484922-9f86d081 | the outer draw is lost | nested render | fixed | 46cbf032 |',
    ];
    expect(
      faultsOf({ rows: { findings }, facts: { isKnownCommit: () => false, isInHistory: () => false } })
    ).toEqual([]);
  });

  it('fails on an outcome outside the five', () => {
    expect(faultsOfRow('moot | 46cbf032')).toEqual([
      '11: expected the outcome fixed, declined, filed, duplicate or left, found "moot".',
    ]);
  });
});

describe('a fixed finding', () => {
  it('passes with a commit of the pull request', () => {
    expect(faultsOfRow('fixed | `46cbf032`')).toEqual([]);
  });

  it('fails with the commit the reviewer read, which holds the fault', () => {
    const [fault] = faultsOfRow('fixed | 46cbf032', { comment: { commit: '46cbf032' } });
    expect(fault).toContain('names a commit the pull request adds after 46cbf032');
  });

  it.each(['89a96e02', 'with a test'])('fails with the proof "%s"', (proof) => {
    expect(faultsOfRow(`fixed | ${proof}`)).toEqual([
      `11: a fixed finding names a commit the pull request adds after c1, found "${proof}".`,
    ]);
  });
});

describe('a declined finding', () => {
  it.each([
    ['a test that passed', NESTED],
    ['a measurement', '`pnpm ref:diff scenes/a.tscn`: 0 px over 2/255'],
    ['a work budget', '`pnpm test:perf --scene glow`: 12 draws before and after'],
    ['a number with its unit', '`pnpm perf:record glow`: 1.1ms, and 2.4ms before'],
    ['a number with a sign', '`pnpm perf:record glow`: -12.3% of the time before'],
    ['an option of pnpm before the script', '`pnpm -s run ref:diff scenes/a.tscn`: 0 px over 2/255'],
  ])('passes with %s', (_, proof) => {
    expect(faultsOfRow(`declined | ${proof}`)).toEqual([]);
  });

  it.each([
    ['a reason', 'only the instances block takes arena ranges'],
    ['a test that did not pass', '`a/nested.test.ts > another suite`'],
    ['a command that measures nothing', '`pnpm build`: 0 errors'],
    ['a command the repository does not have', '`pnpm perf:guess`: 3 ms'],
    ['a command with no number', '`pnpm ref:diff scenes/a.tscn`: no difference'],
    ['a word that starts with a digit', '`pnpm ref:diff scenes/a.tscn`: 2D scenes look the same'],
    ['that word in lower case', '`pnpm ref:diff scenes/a.tscn`: 2d scenes look the same'],
    ['a number that is not the result', '`pnpm ref:diff scenes/a.tscn` is not run, see #2650'],
  ])('fails with %s', (_, proof) => {
    const [fault] = faultsOfRow(`declined | ${proof}`);
    expect(fault).toContain('11: a declined finding names a passed test');
  });
});

describe('a filed finding', () => {
  const PROOF = '#2653, on main at `a/old.ts:67`';

  it('passes for a fault on a line the change left alone, with its place on main', () => {
    expect(faultsOfRow(`filed | ${PROOF}`, { comment: { lines: OLD_LINE } })).toEqual([]);
  });

  it('fails for a fault on a line the pull request added', () => {
    expect(faultsOfRow(`filed | ${PROOF}`)).toEqual([
      '11: the finding is on or beside a line this pull request changes, so fix it here.',
    ]);
  });

  it('passes on a line the pull request added when the reviewer says that main has the fault', () => {
    expect(faultsOfRow(`filed | ${PROOF}`, { comment: { isPreExisting: true } })).toEqual([]);
  });

  it('passes with a path of any character that git tracks', () => {
    const proof = '#12, on main at `patches/three@0.187.0 (a).patch:40`';
    const facts = { isLineOnMain: (path, line) => path === 'patches/three@0.187.0 (a).patch' && line === 40 };
    expect(faultsOfRow(`filed | ${proof}`, { comment: { lines: OLD_LINE }, facts })).toEqual([]);
  });

  it.each(['no issue', 'No issue'])(
    'passes with "%s" and the reason, for a legacy or a rare case',
    (words) => {
      const proof = `${words}: only a TileMap of format 1, on main at \`a/old.ts:67\``;
      expect(faultsOfRow(`filed | ${proof}`, { comment: { isPreExisting: true } })).toEqual([]);
    }
  );

  it('passes for a local finding with no log left, which the proof places on main', () => {
    const findings = [`| 0292412a-11484922-9f86d081 | a scene is kept | memory | filed | ${PROOF} |`];
    expect(faultsOf({ rows: { findings } })).toEqual([]);
  });

  it.each([
    '#2653',
    '#2653, on main at `a/new.ts:3`',
    '#2653, on main at `a/old.ts:81`',
    'no issue: , on main at `a/old.ts:67`',
  ])('fails with the proof "%s"', (proof) => {
    const [fault] = faultsOfRow(`filed | ${proof}`, { comment: { lines: OLD_LINE } });
    expect(fault).toContain(
      '11: a filed finding names its issue, or "no issue: <reason>", and the line on main'
    );
  });
});

describe('a finding that is left', () => {
  it('passes with a reason when the reviewer calls it a nit', () => {
    expect(faultsOfRow('left | the name is that of three', { comment: { isNit: true } })).toEqual([]);
  });

  it('is no fault of its kind, so it asks for no check', () => {
    const findings = ['11', '12'].map((ref) => `| ${ref} | a long name | name | left | that of three |`);
    const comments = [finding('11', { isNit: true }), finding('12', { isNit: true })];
    expect(faultsOf({ rows: { findings }, comments })).toEqual([]);
  });

  it('fails for a finding that the reviewer does not call a nit', () => {
    expect(faultsOfRow('left | the case is rare')).toEqual([
      '11: only a finding that Claude calls a nit is left: fix it, decline it with its proof or file it.',
    ]);
  });
});

describe('a duplicate finding', () => {
  const rows = {
    findings: [
      '| 11 | the outer draw is lost | nested render | fixed | 46cbf032 |',
      '| 12 | the same | nested render | duplicate | 11 |',
    ],
  };

  it('passes beside the row of another finding on the same commit, and repeats no kind', () => {
    expect(faultsOf({ rows, comments: [finding('11'), finding('12')] })).toEqual([]);
  });

  it('reads the reference in backticks too, as a fixed finding reads its commit', () => {
    const [first] = rows.findings;
    const findings = [first, '| 12 | the same | nested render | duplicate | `11` |'];
    expect(faultsOf({ rows: { findings }, comments: [finding('11'), finding('12')] })).toEqual([]);
  });

  it('fails for a finding of a commit that holds the fix: the fix did not hold', () => {
    const comments = [finding('11'), finding('12', { commit: 'c2' })];
    const facts = { isLaterCommit: (commit) => commit === 'c1' };
    expect(faultsOf({ rows, comments, facts })).toEqual([
      '12: a duplicate names a finding with a proof of its own, on the same commit or fixed since, found "11".',
    ]);
  });

  it('passes for a finding of a later commit that the fix came after', () => {
    const comments = [finding('11'), finding('12', { commit: 'c2' })];
    expect(faultsOf({ rows, comments })).toEqual([]);
  });

  it('fails beside a filed finding for a fault on a line the pull request added', () => {
    const findings = [
      '| 11 | an old draw is lost | nested render | filed | #12, on main at a/old.ts:3 |',
      '| 12 | the same | nested render | duplicate | 11 |',
    ];
    const comments = [finding('11', { lines: OLD_LINE }), finding('12')];
    expect(faultsOf({ rows: { findings }, comments })).toEqual([
      '12: the finding is on or beside a line this pull request changes, so fix it here.',
    ]);
  });

  it('passes beside a filed finding when the reviewer says that main has the fault', () => {
    const findings = [
      '| 11 | an old draw is lost | nested render | filed | #12, on main at a/old.ts:3 |',
      '| 12 | the same | nested render | duplicate | 11 |',
    ];
    const comments = [finding('11', { lines: OLD_LINE }), finding('12', { isPreExisting: true })];
    expect(faultsOf({ rows: { findings }, comments })).toEqual([]);
  });

  it('fails when it names another duplicate, which proves nothing', () => {
    const findings = [
      '| 11 | the outer draw is lost | nested render | duplicate | 12 |',
      '| 12 | the same | nested render | duplicate | 11 |',
    ];
    expect(faultsOf({ rows: { findings }, comments: [finding('11'), finding('12')] })).toHaveLength(2);
  });

  it('knows the commit of GitHub by the short hash of a local reference (edge case)', () => {
    const findings = [
      '| 0292412a-11484922-9f86d081 | the outer draw is lost | nested render | fixed | 46cbf032 |',
      '| 12 | the same | nested render | duplicate | 0292412a-11484922-9f86d081 |',
    ];
    const comments = [finding('12', { commit: '0292412aba20edaad97f87a4e85ecff6825136b1' })];
    expect(faultsOf({ rows: { findings }, comments })).toEqual([]);
  });
});

describe('a kind with two findings', () => {
  const findings = [
    '| 11 | the outer draw is lost | nested render | fixed | 46cbf032 |',
    '| 12 | a nested draw clears it | Nested render | fixed | 46cbf032 |',
  ];
  const comments = [finding('11'), finding('12', { commit: 'c2' })];
  const check = `| nested render | ${NESTED} |`;

  it('fails with no check', () => {
    expect(faultsOf({ rows: { findings }, comments })).toEqual([
      '"nested render" has 2 findings and no row under `## Checks`.',
    ]);
  });

  it('passes with a suite that holds a passed case for each finding', () => {
    expect(faultsOf({ rows: { findings, checks: [check] }, comments })).toEqual([]);
  });

  it('fails with a check that holds fewer cases than the kind has findings', () => {
    const checks = ['| nested render | `a/nested.test.ts > a render inside a render > keeps a` |'];
    expect(faultsOf({ rows: { findings, checks }, comments })).toEqual([
      'The check of "nested render" has 1 passed case for 2 fixed findings.',
    ]);
  });

  it('counts one kind for a cell with backticks and one without', () => {
    const quoted = findings.map((row, at) =>
      at === 0 ? row.replace('nested render', '`nested render`') : row
    );
    expect(faultsOf({ rows: { findings: quoted }, comments })).toEqual([
      '"nested render" has 2 findings and no row under `## Checks`.',
    ]);
  });

  it('fails with a check the pull request does not change', () => {
    const facts = { isChangedByPullRequest: () => false };
    expect(faultsOf({ rows: { findings, checks: [check] }, comments, facts })).toEqual([
      'The check of "nested render" is a/nested.test.ts, which this pull request does not change.',
    ]);
  });

  it('fails with a check no commit extends after the last finding of the kind', () => {
    const facts = { isChangedSince: (commit) => commit === 'c1' };
    expect(faultsOf({ rows: { findings, checks: [check] }, comments, facts })).toEqual([
      'The check of "nested render" did not find 12, and a/nested.test.ts has no change since.',
    ]);
  });

  it('fails with a check no commit extends after a later review found a fault of the kind again', () => {
    const again = '| 13 | the same | nested render | duplicate | 11 |';
    const facts = { isChangedSince: (commit) => commit === 'c1' };
    const reviews = [finding('11'), finding('12'), finding('13', { commit: 'c2' })];
    const rows = { findings: [...findings, again], checks: [check] };
    expect(faultsOf({ rows, comments: reviews, facts })).toEqual([
      'The check of "nested render" did not find 13, and a/nested.test.ts has no change since.',
    ]);
  });

  it('fails when the kind has two rows, of which only one would count', () => {
    expect(faultsOf({ rows: { findings, checks: [check, check] }, comments })).toEqual([
      '"nested render" has two rows under `## Checks`: name one suite that holds each case.',
    ]);
  });

  it('asks the check of no commit that this clone does not hold', () => {
    const facts = {
      isKnownCommit: (commit) => commit === 'c1',
      isChangedSince: (commit) => {
        if (commit !== 'c1') throw new Error(`fatal: bad object ${commit}`);
        return true;
      },
    };
    expect(faultsOf({ rows: { findings, checks: [check] }, comments, facts })).toEqual([
      expect.stringContaining('12: this clone does not hold c2'),
    ]);
  });

  it('leaves out a declined finding, which is no fault', () => {
    const [first] = findings;
    const declined = `| 12 | a nested draw clears it | nested render | declined | ${NESTED} |`;
    expect(faultsOf({ rows: { findings: [first, declined] }, comments })).toEqual([]);
  });

  it('asks no case for a filed finding, whose fault stays, and no check for a kind with no other', () => {
    const [first] = findings;
    const filed = (ref) =>
      `| ${ref} | an old draw is lost | nested render | filed | #12, on main at a/old.ts:3 |`;
    const old = ['11', '12'].map((ref) => finding(ref, { lines: OLD_LINE }));
    const checks = ['| nested render | `a/nested.test.ts > a render inside a render > keeps a` |'];
    expect(faultsOf({ rows: { findings: [first, filed(12)], checks }, comments: old })).toEqual([]);
    const lost = [`| nested render | \`a/nested.test.ts > another suite\` |`];
    expect(faultsOf({ rows: { findings: [first, filed(12)], checks: lost }, comments: old })).toEqual([
      'The check of "nested render" has 0 passed cases for 1 fixed finding.',
    ]);
    expect(faultsOf({ rows: { findings: [first, filed(12)] }, comments: old })).toHaveLength(1);
    expect(faultsOf({ rows: { findings: [filed(11), filed(12)] }, comments: old })).toEqual([]);
  });

  it('asks no check of the words of a comment or a document', () => {
    const words = [
      '| 11 | wrong count | text | fixed | 46cbf032 |',
      '| 12 | wrong name | text | fixed | 46cbf032 |',
    ];
    expect(faultsOf({ rows: { findings: words }, comments })).toEqual([]);
  });
});

describe('repeatedKinds', () => {
  it('gives each kind with two faults, with its findings and its check', () => {
    const findings = [
      '| 11 | a | nested render | fixed | 46cbf032 |',
      '| 12 | b | text | fixed | 46cbf032 |',
      '| 13 | c | nested render | fixed | 46cbf032 |',
      '| 14 | d | memory | fixed | 46cbf032 |',
      '| 15 | e | text | fixed | 46cbf032 |',
      '| 16 | f | outer draw | duplicate | `13` |',
    ];
    const tables = stateTables(stateText({ findings, checks: [`| nested render | ${NESTED} |`] }));
    expect(repeatedKinds(tables)).toEqual([
      { kind: 'nested render', count: 2, fixedRefs: ['11', '13'], duplicateRefs: ['16'], check: NESTED },
      { kind: 'text', count: 2, fixedRefs: ['12', '15'], duplicateRefs: [], check: undefined },
    ]);
  });

  it('gives no kind for a table with no row (edge case)', () => {
    expect(repeatedKinds(stateTables(stateText({})))).toEqual([]);
  });

  it('leaves out a row that does not read, which is a fault of its own', () => {
    const findings = ['| 11 | a | memory | fixed | 46cbf032 |', '| 12 | b | memory | fixed |'];
    expect(repeatedKinds(stateTables(stateText({ findings })))).toEqual([]);
  });
});
