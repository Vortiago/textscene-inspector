import { join } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';

/**
 * The code one local review reads, and the groups of files it has finished.
 *
 * @typedef {object} ReviewRun
 * @property {string} tree - git's hash of every file of the reviewed commit.
 * @property {string} base - the commit the diff starts from.
 * @property {string} commit
 * @property {{ index: number, files: string[], findings: LoggedFinding[] }[]} groups
 */

/**
 * @typedef {object} LoggedFinding
 * @property {string} path
 * @property {number} line
 * @property {'important' | 'nit' | 'pre_existing'} severity
 * @property {string} summary
 * @property {boolean} isOnAddedLine
 */

/** The log of a branch, which git ignores. */
export const logPathOf = (branch) =>
  join(REPO_ROOT, '.review-local', `${branch.replaceAll(/[^\w.-]/g, '-')}.json`);

const readsCodeOf =
  ({ tree, base }) =>
  (run) =>
    run.tree === tree && run.base === base;

/**
 * @param {ReviewRun[]} log
 * @param {Omit<ReviewRun, 'groups'>} code
 * @param {ReviewRun['groups'][number]} group - a group whose review completed.
 * @returns {ReviewRun[]}
 */
export function logWith(log, code, group) {
  const run = log.find(readsCodeOf(code)) ?? { ...code, groups: [] };
  const grown = { ...run, groups: [...run.groups, group] };
  return log.includes(run) ? log.with(log.indexOf(run), grown) : [...log, grown];
}

/**
 * The files of `files` no completed review of this exact code has read.
 *
 * @canonical The files a branch's local reviews have not read
 */
export function unreviewedFiles(log, code, files) {
  const read = new Set(log.find(readsCodeOf(code))?.groups.flatMap((group) => group.files));
  return files.filter((file) => !read.has(file));
}

/**
 * Every finding of the log. A review always finds more nits, so a nit needs no row.
 *
 * @canonical The findings of a branch's local reviews
 * @param {ReviewRun[]} log
 * @returns {(import('../pr-state/reviewFindings.mjs').Finding & { tree: string, summary: string })[]}
 */
export function localFindings(log) {
  return log.flatMap(({ commit, tree, groups }) =>
    groups.flatMap(({ index, findings }) =>
      findings.map(({ path, line, severity, summary, isOnAddedLine }, position) => ({
        ref: `${commit.slice(0, 8)}-${index}.${position + 1}`,
        author: 'the local review',
        place: `${path}:${line}`,
        commit,
        tree,
        isOnAddedLine,
        needsRow: severity !== 'nit',
        summary,
      }))
    )
  );
}
