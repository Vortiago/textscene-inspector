import { casesNamed, testReference } from './namedTests.mjs';
import { localFindings, lostFindingOf } from '../review-local/reviewLog.mjs';

/** @typedef {import('./reviewFindings.mjs').Finding} Finding */
/** @typedef {ReturnType<typeof import('./stateTables.mjs').stateTables>} StateTables */

/**
 * What git, vitest and `package.json` say about the names a table holds.
 *
 * @typedef {object} Facts
 * @property {Map<string, string[]>} passedCases - the full name of each passed case, by file.
 * @property {string[]} testFaults - a sentence for each named file that failed, and for a run that did.
 * @property {(commit: string) => boolean} isKnownCommit - whether this clone holds it.
 * @property {(commit: string) => boolean} isInHistory - whether the head builds on it, for a known commit.
 * @property {(path: string) => boolean} isChangedByPullRequest
 * @property {(finding: Finding) => boolean} isOnChangedLine - for a finding of GitHub.
 * @property {(commit: string, path: string) => boolean} isChangedSince - for a commit this clone holds.
 * @property {(commit: string, sha: string) => boolean} isLaterCommit - whether the change adds `sha` after
 *   `commit`, or at all where this clone does not hold `commit`.
 * @property {(path: string, line: number) => boolean} isLineOnMain
 * @property {string[]} scripts - the names of the root scripts.
 */

/** The kind of a finding on the words of a comment or a document, which no test reads. */
const TEXT_KIND = 'text';

const DOES_NOT_APPLY = /^does not apply: \S/;
const ISSUE = /^#\d+$/;
/** `no issue:` is for a legacy or a rare case. */
const FILED_ON_MAIN = /^(?:#\d+|no issue: \S.*), on main at (`?)([^`:]+):(\d+)\1$/i;

const EMPTY_FAMILY =
  'The `## Family` table holds no case: write one row for each, or one that "does not apply: <reason>".';

/** The outcomes with a proof of their own. A duplicate takes the proof of another row. */
const PROVEN = ['fixed', 'declined', 'filed'];

/** The root scripts whose output is a measurement. */
const MEASURES = /^(?:ref|perf):|^(?:test:perf|check:bundle-size)$/;

/** A command, then its number: `2D` is a word, and a digit further on can be that of an issue. */
const MEASUREMENT = /^`pnpm (?:-\S+ |run )*([\w:-]+)[^`]*`: [-+]?\d+(?!\d|d\b)/i;

const plain = (cell) => cell.replaceAll('`', '');

const kindOf = ({ kind }) => plain(kind).toLowerCase();

const passedCasesOf = (cell, { passedCases }) => {
  const reference = testReference(cell);
  return reference ? casesNamed(reference.name, passedCases.get(reference.path) ?? []) : [];
};

const isMeasurement = (proof, { scripts }) => {
  const script = MEASUREMENT.exec(proof)?.[1];
  return script !== undefined && MEASURES.test(script) && scripts.includes(script);
};

function familyFaults({ rows, faults }, facts) {
  if (rows.length + faults.length === 0) return [EMPTY_FAMILY];
  const isCovered = ({ coveredBy }) =>
    DOES_NOT_APPLY.test(coveredBy) || ISSUE.test(coveredBy) || passedCasesOf(coveredBy, facts).length > 0;
  const uncovered = rows
    .filter((row) => !isCovered(row))
    .map((row) => `"${row.case}" names no passed test, no issue and no "does not apply: <reason>".`);
  return [...faults, ...uncovered];
}

/** GitHub gives a whole hash, and a local reference holds the start of one. */
const isSameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

const FAULT_OF_THIS_CHANGE = 'the finding is on or beside a line this pull request changes, so fix it here.';

const NO_NIT =
  'only a finding that Claude calls a nit is left: fix it, decline it with its proof or file it.';

/** A port can carry a fault of main onto a new line, and then the reviewer says so, not the author. */
const mustBeFixedHere = ({ isOnChangedLine, isPreExisting }) => isOnChangedLine && !isPreExisting;

/** The fault of a row by its outcome, or null for one whose proof holds. */
const PROOF_FAULT_OF = {
  fixed: ({ proof }, { commit }, { facts }) =>
    facts.isLaterCommit(commit, plain(proof))
      ? null
      : `a fixed finding names a commit the pull request adds after ${commit.slice(0, 8)}, found "${proof}".`,

  declined: ({ proof }, _finding, { facts }) =>
    passedCasesOf(proof, facts).length > 0 || isMeasurement(proof, facts)
      ? null
      : `a declined finding names a passed test, or a measurement as "\`pnpm <script>\`: <number>", found "${proof}".`,

  filed: ({ proof }, finding, { facts }) => {
    if (mustBeFixedHere(finding)) return FAULT_OF_THIS_CHANGE;
    const [, , path, line] = FILED_ON_MAIN.exec(proof) ?? [];
    return path && facts.isLineOnMain(path, Number(line))
      ? null
      : `a filed finding names its issue, or "no issue: <reason>", and the line on main, as "#12, on main at a/b.ts:3", found "${proof}".`;
  },

  duplicate: ({ proof }, finding, { facts, findingOf, rowOf }) => {
    const ref = plain(proof);
    const row = rowOf(ref);
    if (row?.outcome === 'filed' && mustBeFixedHere(finding)) return FAULT_OF_THIS_CHANGE;
    const original = PROVEN.includes(row?.outcome) ? findingOf(ref) : undefined;
    const isFixedSince = () =>
      row.outcome === 'fixed' && facts.isLaterCommit(finding.commit, plain(row.proof));
    return original && (isSameCommit(original.commit, finding.commit) || isFixedSince())
      ? null
      : `a duplicate names a finding with a proof of its own, on the same commit or fixed since, found "${proof}".`;
  },

  // Each review finds new nits, so a fix of every nit brings one more push and one more review.
  left: (_row, { isNit }) => (isNit ? null : NO_NIT),
};

const unknownCommitFault = ({ commit }) =>
  `this clone does not hold ${commit}, which the reviewer read: run \`git fetch origin ${commit}\`.`;

const REUSED_NAME = ' If the branch is a new one with an old name, delete its log in `.review-local/`.';

const rewrittenFault = ({ commit, isOnGitHub }) =>
  `the branch no longer holds ${commit}, which the reviewer read. A fix is a new commit: undo the amend or the rebase.${isOnGitHub ? '' : REUSED_NAME}`;

function rowFault(row, context) {
  const finding = context.findingOf(row.ref);
  if (!finding) return 'no review finding has this reference.';
  const isKnown = context.facts.isKnownCommit(finding.commit);
  // The commit of a local review can be gone with its clone, so no fetch finds it.
  if (finding.isOnGitHub && !isKnown) return unknownCommitFault(finding);
  if (isKnown && !context.facts.isInHistory(finding.commit)) return rewrittenFault(finding);
  if (!Object.hasOwn(PROOF_FAULT_OF, row.outcome)) {
    return `expected the outcome fixed, declined, filed, duplicate or left, found "${row.outcome}".`;
  }
  return PROOF_FAULT_OF[row.outcome](row, finding, context);
}

function findingRowFaults(rows, context) {
  const seen = new Set();
  return rows.flatMap((row) => {
    const fault = seen.has(row.ref) ? 'the finding has a row already.' : rowFault(row, context);
    seen.add(row.ref);
    return fault ? [`${row.ref}: ${fault}`] : [];
  });
}

function missingRowFault(finding, { isInHistory }) {
  const { ref, author, place, url, commit, isOnGitHub } = finding;
  if (!isOnGitHub && !isInHistory(commit)) return `${ref}: ${rewrittenFault(finding)}`;
  return `No row for ${ref}, ${author} at ${place}.${url ? ` ${url}` : ''}`;
}

function missingRowFaults(rows, reviewFindings, facts) {
  const refs = new Set(rows.map(({ ref }) => ref));
  return reviewFindings
    .filter(({ ref, needsRow }) => needsRow && !refs.has(ref))
    .map((finding) => missingRowFault(finding, facts));
}

/**
 * Each kind with two faults or more, and its check. Only a fixed and a filed finding count.
 *
 * @param {StateTables} tables
 */
export function repeatedKinds({ findings, checks }) {
  const refsOf = (rows, name) => rows.filter(({ outcome }) => outcome === name).map(({ ref }) => ref);
  const faults = findings.rows.filter(({ outcome }) => outcome === 'fixed' || outcome === 'filed');
  const duplicatesOf = (refs) =>
    findings.rows.filter(({ outcome, proof }) => outcome === 'duplicate' && refs.includes(plain(proof)));
  return [...Map.groupBy(faults, kindOf)]
    .filter(([, rows]) => rows.length > 1)
    .map(([kind, rows]) => ({
      kind,
      count: rows.length,
      fixedRefs: refsOf(rows, 'fixed'),
      duplicateRefs: duplicatesOf(refsOf(rows, 'fixed')).map(({ ref }) => ref),
      check: checks.rows.find((row) => kindOf(row) === kind)?.check,
    }));
}

function secondCheckFaults(rows) {
  return [...Map.groupBy(rows, kindOf)]
    .filter(([, checks]) => checks.length > 1)
    .map(([kind]) => `"${kind}" has two rows under \`## Checks\`: name one suite that holds each case.`);
}

const counted = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function checkFault({ kind, count, fixedRefs, duplicateRefs, check }, { findingOf, facts }) {
  if (check === undefined) return `"${kind}" has ${count} findings and no row under \`## Checks\`.`;
  const cases = passedCasesOf(check, facts).length;
  if (cases < fixedRefs.length) {
    return `The check of "${kind}" has ${counted(cases, 'passed case')} for ${counted(fixedRefs.length, 'fixed finding')}.`;
  }
  const { path } = testReference(check);
  if (!facts.isChangedByPullRequest(path)) {
    return `The check of "${kind}" is ${path}, which this pull request does not change.`;
  }
  const missed = [...fixedRefs, ...duplicateRefs].find((ref) => {
    const commit = findingOf(ref)?.commit;
    return commit && facts.isKnownCommit(commit) && !facts.isChangedSince(commit, path);
  });
  return missed ? `The check of "${kind}" did not find ${missed}, and ${path} has no change since.` : null;
}

/**
 * What the tables leave open. Empty: each finding has its proof, each kind its check, each case its test.
 *
 * @param {object} input
 * @param {StateTables} input.tables
 * @param {Finding[]} input.githubFindings
 * @param {import('../review-local/reviewLog.mjs').Review[]} input.log
 * @param {Facts} input.facts
 * @returns {string[]}
 */
export function tableFaults({ tables, githubFindings, log, facts }) {
  const onGitHub = githubFindings.map((finding) => ({
    ...finding,
    isOnChangedLine: facts.isOnChangedLine(finding),
  }));
  const reviewFindings = [...onGitHub, ...localFindings(log)];
  const byRef = new Map(reviewFindings.map((finding) => [finding.ref, finding]));
  const { family, findings, checks } = tables;
  const context = {
    facts,
    findingOf: (ref) => byRef.get(ref) ?? lostFindingOf(ref),
    rowOf: (ref) => findings.rows.find((row) => row.ref === ref),
  };
  return [
    ...facts.testFaults,
    ...familyFaults(family, facts),
    ...findings.faults,
    ...missingRowFaults(findings.rows, reviewFindings, facts),
    ...findingRowFaults(findings.rows, context),
    ...checks.faults,
    ...secondCheckFaults(checks.rows),
    ...repeatedKinds(tables)
      .filter(({ kind, fixedRefs }) => kind !== TEXT_KIND && fixedRefs.length > 0)
      .map((repeated) => checkFault(repeated, context))
      .filter(Boolean),
  ];
}
