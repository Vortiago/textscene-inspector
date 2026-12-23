/**
 * The changed files of a push or a working tree, and the check plan for them. The pre-push hook
 * and `pnpm check` share these reads.
 */

import { execFileSync } from 'node:child_process';
import { isBundleInput } from '../check-bundle-size/bundleInputs.mjs';
import { changedEntries } from '../gitNameStatus.mjs';
import { isEngineTestInput } from '../godot-ref/engineTestInputs.mjs';
import { hasEngine } from '../godot-ref/engineTools.mjs';
import { readTestsBeside } from './colocatedTests.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';
import { planChecks, STATIC_GATE, TREE_SCANS } from './prePushPlan.mjs';
import { readSourceSweeps } from './sourceSweeps.mjs';

/**
 * Room for the diff of a whole branch. Node's default of 1 MB stops the command with `ENOBUFS`,
 * and 2 of the last 49 commits on main carry a text diff past it, the largest 4.4 MB.
 */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** A path prints as it is, not in quotes with octal bytes. */
const PLAIN_PATHS = ['-c', 'core.quotePath=false'];

/** The stdout of `git <args>`, its end trimmed. A failed command throws, and its stderr stays hidden. */
export function git(...args) {
  return execFileSync('git', [...PLAIN_PATHS, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: MAX_OUTPUT_BYTES,
  }).trimEnd();
}

/**
 * The text of `path` at `revision`, or undefined where the revision has no such file.
 *
 * @canonical Read a file at a git revision
 */
export function readAt(revision, path, run = git) {
  try {
    return run('cat-file', 'blob', `${revision}:${path}`);
  } catch {
    // A file the change adds or renames has no text there.
    return undefined;
  }
}

/** Whether a git command that answers with its exit status alone says yes. */
function succeeds(run, ...args) {
  try {
    run(...args);
    return true;
  } catch {
    // Git ends with 1 for a plain no, and with 128 for a commit that this clone does not hold.
    return false;
  }
}

/** @canonical Whether this clone holds a commit */
export const holdsCommit = (commit, run = git) => succeeds(run, 'cat-file', '-e', `${commit}^{commit}`);

/** @canonical Whether `rev` is `ancestor` or builds on it */
export const isAncestor = (ancestor, rev, run = git) =>
  succeeds(run, 'merge-base', '--is-ancestor', ancestor, rev);

/**
 * Whether `rev` is checked out in a tree with no edit and no untracked file, so the disk holds it whole.
 *
 * @canonical Whether the working tree holds a revision's files
 */
export function treeHolds(rev, run = git) {
  try {
    if (run('rev-parse', '--verify', `${rev}^{commit}`) !== run('rev-parse', 'HEAD^{commit}')) return false;
  } catch {
    // A revision this clone cannot name is not checked out.
    return false;
  }
  return run('status', '--porcelain', '-z', '--untracked-files=normal') === '';
}

/** The commit where `rev` left `origin/main`, or undefined when this clone has no `origin/main`. */
export function mergeBaseWithMain(rev, run = git) {
  try {
    return run('merge-base', rev, 'origin/main');
  } catch {
    // The caller runs the static checks over the whole repository.
    return undefined;
  }
}

/** The paths in `git diff --name-status --no-renames` output, split by whether they still exist. */
export function parseNameStatus(text) {
  const changed = [];
  const deleted = [];
  for (const { change, path } of changedEntries(text)) {
    (change === 'removed' ? deleted : changed).push(path);
  }
  return { changed, deleted };
}

/**
 * The commands for `files`, the changed and deleted paths on disk. Undefined `files` means the base
 * of the change is unknown, so the plan runs the static checks over the whole repository.
 */
export function planForFiles(files) {
  return files === undefined
    ? STATIC_GATE
    : planChecks({
        ...files,
        isNegativeFixture,
        testsBeside: readTestsBeside,
        isEngineTestInput,
        isBundleInput,
        hasEngine,
        treeScans: [...TREE_SCANS, ...readSourceSweeps(new Set(TREE_SCANS.flatMap(({ tests }) => tests)))],
      });
}
