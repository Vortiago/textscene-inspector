import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';

/** The log of a branch, which git ignores. */
export const logPathOf = (branch) =>
  join(REPO_ROOT, '.review-local', `${branch.replaceAll(/[^\w.-]/g, '-')}.json`);

/**
 * @canonical Read the log of a branch's local reviews
 * @returns {import('./reviewLog.mjs').ReviewRun[]} the log of `branch`, empty before its first review.
 */
export function readReviewLog(branch) {
  const path = logPathOf(branch);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];
}

export function writeReviewLog(branch, log) {
  const path = logPathOf(branch);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(log, null, 2)}\n`);
}
