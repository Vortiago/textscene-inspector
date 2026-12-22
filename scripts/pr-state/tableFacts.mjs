import { git, readAt } from '../githooks/changes.mjs';
import { testReference } from './namedTests.mjs';

/**
 * The test files the tables name, once each.
 *
 * @param {ReturnType<typeof import('./stateTables.mjs').stateTables>} tables
 */
export function namedTestFiles({ family, findings, checks }) {
  const cells = [
    ...family.rows.map(({ coveredBy }) => coveredBy),
    ...findings.rows.map(({ proof }) => proof),
    ...checks.rows.map(({ check }) => check),
  ];
  return [...new Set(cells.flatMap((cell) => testReference(cell)?.path ?? []))];
}

const COMMIT = /^[0-9a-f]{7,40}$/;

/** Asks git once for each commit, as the rows of one review name one commit. */
function perCommit(read) {
  const known = new Map();
  return (commit) => {
    if (!known.has(commit)) known.set(commit, read(commit));
    return known.get(commit);
  };
}

/**
 * What git says about the commits and the files a table names, for the change from `base` to `head`.
 *
 * @returns {Omit<import('./tableFaults.mjs').Facts, 'passedCases' | 'scripts'>}
 */
export function gitFacts({ base, head }, run = git) {
  const linesOf = (...args) => run(...args).split('\n');
  const pathsChangedSince = perCommit(
    (commit) =>
      new Set(linesOf('-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', commit, head))
  );
  const commitsAfter = perCommit((commit) => linesOf('rev-list', head, `^${base}`, `^${commit}`));
  const isChangedSince = (commit, path) => pathsChangedSince(commit).has(path);
  return {
    isChangedSince,
    isChangedByPullRequest: (path) => isChangedSince(base, path),
    isLaterCommit: (commit, sha) =>
      COMMIT.test(sha) && commitsAfter(commit).some((later) => later.startsWith(sha)),
    isLineOnBase: (path, line) => line >= 1 && line <= (readAt(base, path, run)?.split('\n').length ?? 0),
  };
}
