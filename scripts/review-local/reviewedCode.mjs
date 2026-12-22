import { git } from '../githooks/changes.mjs';
import { isReviewed, parseNumstat } from './fileGroups.mjs';

/**
 * What a review of the commit `commit` against the commit `base` reads: each text file that REVIEW.md covers.
 *
 * @canonical The code a local review reads, with the name its log keeps
 */
export function reviewedCode(base, commit, run = git) {
  const numstat = run('-c', 'core.quotePath=false', 'diff', '--numstat', '--no-renames', base, commit);
  return {
    code: { tree: run('rev-parse', `${commit}^{tree}`), base, commit },
    files: parseNumstat(numstat).filter(({ path }) => isReviewed(path)),
  };
}
