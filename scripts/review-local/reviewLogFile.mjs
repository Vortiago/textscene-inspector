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

/** The JSON in `path`, or nothing when no file is there. `what` names the content in an error. */
export function readJson(path, what) {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`expected the JSON of ${what} in ${path}: ${error.message}`, { cause: error });
  }
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  // A rename is whole or not at all, so a write that stops leaves the old file.
  const written = `${path}.${process.pid}`;
  writeFileSync(written, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(written, path);
}

/**
 * @canonical Read the log of a branch's local reviews
 * @returns {import('./reviewLog.mjs').Review[]} the log of `branch`, empty before its first review.
 */
export const readReviewLog = (branch) => readJson(logPathOf(branch), 'the log of a review') ?? [];

export const writeReviewLog = (branch, log) => writeJson(logPathOf(branch), log);
