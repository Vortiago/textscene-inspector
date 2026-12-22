import { git, mergeBaseWithMain, readAt } from '../githooks/changes.mjs';
import { contentEdits, hunksOf, PLAIN_DIFF } from '../gitDiff.mjs';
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

const linesIn = (text) => text.split('\n').filter(Boolean);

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

/**
 * The lines each file loses and gets between two commits, wherever they stand, or the hashes of a binary one.
 *
 * @returns {Map<string, string>}
 */
function editsBetween(from, to, run) {
  const range = ['--no-renames', from, to];
  const edits = contentEdits(run('diff', '--raw', '--no-abbrev', ...range));
  const hunks = Map.groupBy(hunksOf(run('diff', '-U0', ...PLAIN_DIFF, ...range)), ({ path }) => path);
  for (const [path, ofFile] of hunks) {
    if (edits.has(path)) edits.set(path, ofFile.flatMap(({ body }) => body).join('\n'));
  }
  return edits;
}

/** Tells whether a commit of `head` only repeats what the reviewed `commit` held, under another hash. */
function rewriteTest({ commit, head, base }, run) {
  const editText = (from, to) => JSON.stringify([...editsBetween(from, to, run)]);
  const rewritten = linesIn(run('rev-list', commit, `^${head}`, `^${base}`));
  if (rewritten.length === 0) return () => false;
  const fork = run('merge-base', commit, head);
  // A rebase and an amend repeat one commit, and a squash repeats all of them since the fork.
  const edits = new Set(rewritten.flatMap((old) => [editText(`${old}^`, old), editText(fork, old)]));
  return (later) => edits.has(editText(`${later}^`, later));
}

/**
 * What git says about the commits and the files a table names, for the change from `base` to `head`.
 *
 * @returns {Omit<import('./tableFaults.mjs').Facts, 'passedCases' | 'testFaults' | 'scripts'>}
 */
export function gitFacts({ base, head }, run = git) {
  const isKnownCommit = perCommit((commit) => holdsCommit(commit, run));
  const editsAt = perCommit((commit) => editsBetween(run('merge-base', base, commit), commit, run));
  const commitsAfter = perCommit((commit) => {
    if (!isKnownCommit(commit)) return linesIn(run('rev-list', head, `^${base}`));
    const isRewrite = rewriteTest({ commit, head, base }, run);
    return linesIn(run('rev-list', head, `^${commit}`, `^${base}`)).filter((later) => !isRewrite(later));
  });
  const pathsDiffering = perCommit(
    (commit) => new Set(linesIn(run('diff', '--name-only', '--no-renames', commit, head)))
  );
  const isRangeChanged = perCommit((commit) => changedRangeTest(base, commit, run));
  return {
    isKnownCommit,
    isOnChangedLine: ({ commit, lines }) => !lines || !isKnownCommit(commit) || isRangeChanged(commit)(lines),
    // Main changes the text of a file, and a new base changes the edit of one that nobody touched.
    isChangedSince: (commit, path) =>
      pathsDiffering(commit).has(path) && editsAt(commit).get(path) !== editsAt(head).get(path),
    isChangedByPullRequest: (path) => pathsDiffering(base).has(path),
    isLaterCommit: (commit, sha) =>
      COMMIT.test(sha) && commitsAfter(commit).some((later) => later.startsWith(sha)),
    isLineOnMain: (path, line) => line >= 1 && line <= lineCountOnMain(path, head, run),
  };
}
