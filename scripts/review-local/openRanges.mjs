import { git, isAncestor } from '../githooks/changes.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { lastReviewOf, unreviewedFiles } from './reviewLog.mjs';

/**
 * What the next reviews read: a fix from the last review of its file, any other change from the base.
 *
 * @param {{ base: string, commit: string }} branch
 * @param {import('./reviewLog.mjs').Review[]} log
 * @returns {{ base: string, files: ReturnType<typeof reviewedCode>['files'] }[]}
 */
export function openRanges({ base, commit }, log, run = git) {
  const open = unreviewedFiles(log, reviewedCode(base, commit, run).files);
  const startOf = (file) => {
    const last = lastReviewOf(log, file)?.commit;
    return last && isAncestor(last, commit, run) ? last : base;
  };
  return [...Map.groupBy(open, startOf)].map(([start, files]) => {
    const paths = new Set(files.map(({ path }) => path));
    return {
      base: start,
      files: reviewedCode(start, commit, run).files.filter(({ path }) => paths.has(path)),
    };
  });
}
