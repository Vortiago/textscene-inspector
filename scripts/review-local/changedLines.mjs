import { git, parseNameStatus } from '../githooks/changes.mjs';
import { hunksOf, PLAIN_DIFF } from '../gitDiff.mjs';

/** A hunk that removes more than it adds leaves a gap: the line on each side stands for the lost one. */
function holds({ start, count, body }, line) {
  const first = count > 0 ? start : start + 1;
  const removed = body.filter((text) => text.startsWith('-')).length;
  const gap = removed > count ? 1 : 0;
  return line >= first - gap && line < first + count + gap;
}

/**
 * Tells a place the change touches from one it left alone. A file it deletes has no line left alone.
 *
 * @param {{ changed: string[], deleted: string[] }} paths - every path of the change.
 * @param {string} diff - `git diff -U0 --no-renames` output, uncoloured, with the `a/` and `b/` prefixes.
 */
export function changedLineTest({ changed, deleted }, diff) {
  const hunksByPath = Map.groupBy(hunksOf(diff), ({ path }) => path);
  return ({ path, line }) => {
    if (deleted.includes(path)) return true;
    if (line === null) return changed.includes(path);
    return hunksByPath.get(path)?.some((hunk) => holds(hunk, line)) ?? false;
  };
}

/**
 * The test of `changedLineTest` for what the commit `commit` changes since the commit `base`.
 *
 * @canonical Whether a line of a review finding is one that the change touches
 */
export function readChangedLines(base, commit, run = git) {
  return changedLineTest(
    parseNameStatus(run('diff', '--name-status', '--no-renames', base, commit)),
    run('diff', '-U0', '--no-renames', ...PLAIN_DIFF, base, commit)
  );
}
