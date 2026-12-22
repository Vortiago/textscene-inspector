/**
 * The changed files of a push or a working tree, and the check plan for them. The pre-push hook
 * and `pnpm check` share these reads.
 */

import { execFileSync } from 'node:child_process';
import { isBundleInput } from '../check-bundle-size/bundleInputs.mjs';
import { changedEntries } from '../gitNameStatus.mjs';
import { isEngineTestInput } from '../godot-ref/engineTestInputs.mjs';
import { hasEngine } from '../godot-ref/engineTools.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readTestsBeside } from './colocatedTests.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';
import { planChecks, STATIC_GATE } from './prePushPlan.mjs';

/**
 * Room for the diff of a whole branch. Node's default of 1 MB stops the command with `ENOBUFS`,
 * and 2 of the last 49 commits on main carry a text diff past it, the largest 4.4 MB.
 */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** The trimmed stdout of `git <args>`. A failed command throws, and its stderr stays hidden. */
export function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: MAX_OUTPUT_BYTES,
  }).trim();
}

/**
 * The repo-relative path of each file git tracks.
 *
 * @canonical The files git tracks
 */
export function trackedFiles() {
  return git('-C', REPO_ROOT, 'ls-files', '-z').split('\0').filter(Boolean);
}

/**
 * The text of `path` at `revision`, or undefined where the revision has no such file.
 *
 * @canonical Read a file at a git revision
 */
export function readAt(revision, path, run = git) {
  try {
    return run('show', `${revision}:${path}`);
  } catch {
    // A file the change adds or renames has no text there.
    return undefined;
  }
}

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
      });
}
