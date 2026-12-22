import { casesNamed, testReference } from './namedTests.mjs';
import { localFindingOf } from './reviewFindings.mjs';

/** @typedef {import('./reviewFindings.mjs').Finding} Finding */
/** @typedef {ReturnType<typeof import('./stateTables.mjs').stateTables>} StateTables */

/**
 * What git, vitest and `package.json` say about the names a table holds.
 *
 * @typedef {object} Facts
 * @property {Map<string, string[]>} passedCases - the full name of each passed case, by file.
 * @property {(path: string) => boolean} isChangedByPullRequest
 * @property {(commit: string, path: string) => boolean} isChangedSince
 * @property {(commit: string, sha: string) => boolean} isLaterCommit - whether the pull request adds `sha` after `commit`.
 * @property {(path: string, line: number) => boolean} isLineOnBase
 * @property {string[]} scripts - the names of the root scripts.
 */

/** The kind of a finding on the words of a comment or a document, which no test reads. */
const TEXT_KIND = 'text';

const DOES_NOT_APPLY = /^does not apply: \S/;
const ISSUE = /^#\d+$/;
const FILED_ON_MAIN = /^#\d+, on main at `?([\w./-]+):(\d+)`?$/;

/** The root scripts whose output is a measurement. */
const MEASURES = /^(?:ref|perf):|^(?:test:perf|check:bundle-size)$/;
const MEASUREMENT = /^`pnpm ([\w:-]+)[^`]*`.*\d/;

const kindOf = ({ kind }) => kind.toLowerCase();

const passedCasesOf = (cell, { passedCases }) => {
  const reference = testReference(cell);
  return reference ? casesNamed(reference.name, passedCases.get(reference.path) ?? []) : [];
};

const isMeasurement = (proof, { scripts }) => {
  const script = MEASUREMENT.exec(proof)?.[1];
  return script !== undefined && MEASURES.test(script) && scripts.includes(script);
};

function familyFaults({ rows, faults }, facts) {
  if (faults.length > 0) return faults;
  if (rows.length === 0) return ['The `## Family` table holds no case.'];
  const isCovered = ({ coveredBy }) =>
    DOES_NOT_APPLY.test(coveredBy) || ISSUE.test(coveredBy) || passedCasesOf(coveredBy, facts).length > 0;
  return rows
    .filter((row) => !isCovered(row))
    .map((row) => `"${row.case}" names no passed test, no issue and no "does not apply: <reason>".`);
}

/** The fault of a row by its outcome, or null for one whose proof holds. */
const PROOF_FAULT_OF = {
  fixed: ({ proof }, { commit }, { isLaterCommit }) =>
    isLaterCommit(commit, proof.replaceAll('`', ''))
      ? null
      : `a fixed finding names a commit the pull request adds after ${commit.slice(0, 8)}, found "${proof}".`,

  declined: ({ proof }, _finding, facts) =>
    passedCasesOf(proof, facts).length > 0 || isMeasurement(proof, facts)
      ? null
      : `a declined finding names a passed test, or a \`pnpm\` measurement with its number, found "${proof}".`,

  filed: ({ proof }, { isOnAddedLine }, { isLineOnBase }) => {
    if (isOnAddedLine) return 'the finding is on a line this pull request adds, so fix it here.';
    const [, path, line] = FILED_ON_MAIN.exec(proof) ?? [];
    return path && isLineOnBase(path, Number(line))
      ? null
      : `a filed finding names its issue and the line on main, as "#12, on main at a/b.ts:3", found "${proof}".`;
  },

  duplicate: ({ ref, proof }, { commit }, _facts, findingOf) =>
    proof !== ref && findingOf(proof)?.commit === commit
      ? null
      : `a duplicate names another finding of the same commit, found "${proof}".`,
};

const OUTCOMES = Object.keys(PROOF_FAULT_OF);

function rowFault(row, { findingOf, facts }) {
  const finding = findingOf(row.ref);
  if (!finding) return 'no review finding has this reference.';
  if (!OUTCOMES.includes(row.outcome)) {
    return `expected the outcome fixed, declined, filed or duplicate, found "${row.outcome}".`;
  }
  return PROOF_FAULT_OF[row.outcome](row, finding, facts, findingOf);
}

function findingRowFaults(rows, context) {
  const seen = new Set();
  return rows.flatMap((row) => {
    const fault = seen.has(row.ref) ? 'the finding has a row already.' : rowFault(row, context);
    seen.add(row.ref);
    return fault ? [`${row.ref}: ${fault}`] : [];
  });
}

function missingRowFaults(rows, reviewFindings) {
  const refs = new Set(rows.map(({ ref }) => ref));
  return reviewFindings
    .filter(({ ref, needsRow }) => needsRow && !refs.has(ref))
    .map(({ ref, author, place, url }) => `No row for ${ref}, ${author} at ${place}.${url ? ` ${url}` : ''}`);
}

/**
 * Each kind with two faults or more, with its check. A declined finding is no fault.
 *
 * @param {StateTables} tables
 */
export function repeatedKinds({ findings, checks }) {
  const faults = findings.rows.filter(({ outcome }) => outcome === 'fixed' || outcome === 'filed');
  return [...Map.groupBy(faults, kindOf)]
    .filter(([, rows]) => rows.length > 1)
    .map(([kind, rows]) => ({
      kind,
      refs: rows.map(({ ref }) => ref),
      check: checks.rows.find((row) => kindOf(row) === kind)?.check,
    }));
}

function checkFault({ kind, refs, check }, { findingOf, facts }) {
  if (check === undefined) return `"${kind}" has ${refs.length} findings and no row under \`## Checks\`.`;
  const cases = passedCasesOf(check, facts).length;
  if (cases < refs.length) {
    return `The check of "${kind}" has ${cases} passed ${cases === 1 ? 'case' : 'cases'} for ${refs.length} findings.`;
  }
  const { path } = testReference(check);
  if (!facts.isChangedByPullRequest(path)) {
    return `The check of "${kind}" is ${path}, which this pull request does not change.`;
  }
  const missed = refs.find((ref) => findingOf(ref) && !facts.isChangedSince(findingOf(ref).commit, path));
  return missed ? `The check of "${kind}" did not find ${missed}, and ${path} has no change since.` : null;
}

/**
 * What the tables leave open. Empty: each finding has its proof, each kind its check, each case its test.
 *
 * @param {{ tables: StateTables, reviewFindings: Finding[], facts: Facts }} input
 * @returns {string[]}
 */
export function tableFaults({ tables, reviewFindings, facts }) {
  const byRef = new Map(reviewFindings.map((finding) => [finding.ref, finding]));
  const context = { facts, findingOf: (ref) => byRef.get(ref) ?? localFindingOf(ref) };
  const { family, findings, checks } = tables;
  return [
    ...familyFaults(family, facts),
    ...findings.faults,
    ...missingRowFaults(findings.rows, reviewFindings),
    ...findingRowFaults(findings.rows, context),
    ...checks.faults,
    ...repeatedKinds(tables)
      .filter(({ kind }) => kind !== TEXT_KIND)
      .map((repeated) => checkFault(repeated, context))
      .filter(Boolean),
  ];
}
