import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { REPO_ROOT } from '../repoRoot.mjs';

/** What git names the branch of a detached HEAD, on which every change would share one log. */
const NO_BRANCH = 'HEAD';

/** The log of a branch, which git ignores. */
export function logPathOf(branch) {
  if (branch === NO_BRANCH) throw new Error('expected a branch to be checked out, found a detached HEAD');
  return join(REPO_ROOT, '.review-local', `${encodeURIComponent(branch)}.json`);
}

/**
 * @canonical Read the log of a branch's local reviews
 * @returns {import('./reviewLog.mjs').ReviewRun[]} the log of `branch`, empty before its first review.
 */
export function readReviewLog(branch) {
  const path = logPathOf(branch);
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`expected the JSON log of a review in ${path}: ${error.message}`, { cause: error });
  }
}

export function writeReviewLog(branch, log) {
  const path = logPathOf(branch);
  mkdirSync(dirname(path), { recursive: true });
  // A rename is whole or not at all, so a write that stops leaves the old log.
  const written = `${path}.${process.pid}`;
  writeFileSync(written, `${JSON.stringify(log, null, 2)}\n`);
  renameSync(written, path);
}
