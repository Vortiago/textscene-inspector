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

/**
 * What git says about the commits and the files a table names, for the change from `base` to `head`.
 *
 * @returns {Omit<import('./tableFaults.mjs').Facts, 'passedCases' | 'scripts'>}
 */
export function gitFacts({ base, head }, run = git) {
  const isChangedSince = (commit, path) => run('diff', '--name-only', commit, head, '--', path) !== '';
  return {
    isChangedSince,
    isChangedByPullRequest: (path) => isChangedSince(base, path),
    isLaterCommit: (commit, sha) =>
      COMMIT.test(sha) &&
      run('rev-list', head, `^${base}`, `^${commit}`)
        .split('\n')
        .some((later) => later.startsWith(sha)),
    isLineOnBase: (path, line) => line >= 1 && line <= (readAt(base, path, run)?.split('\n').length ?? 0),
  };
}
