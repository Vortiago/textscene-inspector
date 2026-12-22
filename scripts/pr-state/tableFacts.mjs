import { git, mergeBaseWithMain, readAt } from '../githooks/changes.mjs';
import { testReference } from './namedTests.mjs';

/**
 * The tests the tables name.
 *
 * @param {ReturnType<typeof import('./stateTables.mjs').stateTables>} tables
 */
export function testsNamedIn({ family, findings, checks }) {
  const cells = [
    ...family.rows.map(({ coveredBy }) => coveredBy),
    ...findings.rows.map(({ proof }) => proof),
    ...checks.rows.map(({ check }) => check),
  ];
  return cells.map(testReference).filter(Boolean);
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

function holdsCommit(commit, run) {
  try {
    run('cat-file', '-e', `${commit}^{commit}`);
    return true;
  } catch {
    // Git exits with an error for a commit that this clone does not hold.
    return false;
  }
}

function lineCountOnMain(path, head, run) {
  const main = mergeBaseWithMain(head, run);
  const text = main && readAt(main, path, run);
  return text === undefined ? 0 : text.split('\n').length;
}

/**
 * What git says about the commits and the files a table names, for the change from `base` to `head`.
 *
 * @returns {Omit<import('./tableFaults.mjs').Facts, 'passedCases' | 'scripts'>}
 */
export function gitFacts({ base, head }, run = git) {
  const linesOf = (...args) => run('-c', 'core.quotePath=false', ...args).split('\n');
  // `--cc` names the files that a merge itself edits, and none that it takes from main.
  const pathsEditedAfter = perCommit(
    (commit) =>
      new Set(
        linesOf('log', '--format=', '--name-only', '--no-renames', '--cc', head, `^${base}`, `^${commit}`)
      )
  );
  // A rebase gives the reviewed commit a new hash, and `--cherry-pick` leaves that copy out.
  const commitsAfter = perCommit((commit) =>
    linesOf('rev-list', '--cherry-pick', '--right-only', `${commit}...${head}`, `^${base}`)
  );
  const changedPaths = new Set(linesOf('diff', '--name-only', '--no-renames', base, head));
  return {
    isKnownCommit: perCommit((commit) => holdsCommit(commit, run)),
    isChangedSince: (commit, path) => pathsEditedAfter(commit).has(path),
    isChangedByPullRequest: (path) => changedPaths.has(path),
    isLaterCommit: (commit, sha) =>
      COMMIT.test(sha) && commitsAfter(commit).some((later) => later.startsWith(sha)),
    isLineOnMain: (path, line) => line >= 1 && line <= lineCountOnMain(path, head, run),
  };
}
