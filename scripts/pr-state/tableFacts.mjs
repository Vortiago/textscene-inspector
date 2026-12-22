import { git, mergeBaseWithMain, readAt } from '../githooks/changes.mjs';
import { hunksOf, PLAIN_DIFF } from '../gitDiff.mjs';
import { readChangedLines } from '../review-local/changedLines.mjs';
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
  return text ? text.split('\n').length : 0;
}

/** Tells whether the change up to a commit touches one of the lines, or has a gap beside them. */
function changedRangeTest(base, commit, run) {
  // The first alone counts the lines of a squash-merged parent, and the second those that main changed since.
  const starts = new Set([run('merge-base', base, commit), base]);
  const tests = [...starts].map((start) => readChangedLines(start, commit, run));
  const isChanged = (place) => tests.every((test) => test(place));
  return ({ path, first, last }) => {
    for (let line = first; line <= last; line += 1) if (isChanged({ path, line })) return true;
    return false;
  };
}

const NO_EDIT = JSON.stringify([]);

/** The lines that a commit removes and adds, whatever stands around them. A merge has none of its own. */
const editTextOf = (commit, run) =>
  JSON.stringify(
    hunksOf(run('show', '--format=', '-U0', '--no-renames', ...PLAIN_DIFF, commit)).map(({ path, body }) => [
      path,
      ...body,
    ])
  );

/** The files that each commit edits: of a merge, those it leaves other than git merges them. */
const OWN_EDITS = ['log', '--no-walk', '--format=', '--name-only', '--no-renames', '--remerge-diff'];

/**
 * What git says about the commits and the files a table names, for the change from `base` to `head`.
 *
 * @returns {Omit<import('./tableFaults.mjs').Facts, 'passedCases' | 'testFaults' | 'scripts'>}
 */
export function gitFacts({ base, head }, run = git) {
  const linesOf = (...args) =>
    run(...args)
      .split('\n')
      .filter(Boolean);
  const isKnownCommit = perCommit((commit) => holdsCommit(commit, run));
  const editText = perCommit((commit) => editTextOf(commit, run));
  const commitsAfter = perCommit((commit) => {
    if (!isKnownCommit(commit)) return linesOf('rev-list', head, `^${base}`);
    const rebasedAway = linesOf('rev-list', `^${head}`, commit, `^${base}`).map(editText);
    // A rebase copies each commit. Git's own test, `--cherry-pick`, compares the lines around an edit too.
    const isCopy = (later) => editText(later) !== NO_EDIT && rebasedAway.includes(editText(later));
    const added = linesOf('rev-list', head, `^${commit}`, `^${base}`);
    return rebasedAway.length > 0 ? added.filter((later) => !isCopy(later)) : added;
  });
  const pathsEditedAfter = perCommit((commit) => {
    const commits = commitsAfter(commit);
    return new Set(commits.length > 0 ? linesOf(...OWN_EDITS, ...commits) : []);
  });
  const pathsDiffering = perCommit(
    (commit) => new Set(linesOf('diff', '--name-only', '--no-renames', commit, head))
  );
  const isRangeChanged = perCommit((commit) => changedRangeTest(base, commit, run));
  return {
    isKnownCommit,
    isOnChangedLine: ({ commit, lines }) => !lines || !isKnownCommit(commit) || isRangeChanged(commit)(lines),
    // An amend edits the paths of the whole commit, and a merge of main changes the text of other paths.
    isChangedSince: (commit, path) => pathsEditedAfter(commit).has(path) && pathsDiffering(commit).has(path),
    isChangedByPullRequest: (path) => pathsDiffering(base).has(path),
    isLaterCommit: (commit, sha) =>
      COMMIT.test(sha) && commitsAfter(commit).some((later) => later.startsWith(sha)),
    isLineOnMain: (path, line) => line >= 1 && line <= lineCountOnMain(path, head, run),
  };
}
