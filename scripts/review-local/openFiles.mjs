import { git, isAncestor } from '../githooks/changes.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { reviewsOf, unreviewedFiles } from './reviewLog.mjs';

/** @typedef {ReturnType<typeof reviewedCode>['files'][number]} ChangedFile */

/**
 * What the next reviews read: a fix from the last review of its file, each other change from the base.
 *
 * @param {{ base: string, commit: string }} branch
 * @param {import('./reviewLog.mjs').Review[]} log
 * @returns {(ChangedFile & { from: string })[]}
 */
export function openFiles({ base, commit }, log, run = git) {
  const startOf = (file) =>
    reviewsOf(log, file).findLast((review) => isAncestor(review.commit, commit, run))?.commit ?? base;
  const open = unreviewedFiles(log, reviewedCode(base, commit, run).files);
  return [...Map.groupBy(open, startOf)].flatMap(([from, files]) => {
    const paths = new Set(files.map(({ path }) => path));
    return reviewedCode(from, commit, run)
      .files.filter(({ path }) => paths.has(path))
      .map((file) => ({ ...file, from }));
  });
}
