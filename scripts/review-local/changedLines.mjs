import { hunksOf } from '../gitDiff.mjs';

/** A hunk that only removes has no line of its own: the line on each side of the gap stands for it. */
const holds = ({ start, count }, line) =>
  count > 0 ? line >= start && line < start + count : line === start || line === start + 1;

/**
 * Tells a place the change touches from one it left alone. A file it deletes has no line left alone.
 *
 * @param {string[]} paths - every path of the change.
 * @param {string} diff - `git diff -U0 --no-renames` output, uncoloured, with the `a/` and `b/` prefixes.
 */
export function changedLineTest(paths, diff) {
  const changed = new Set(paths);
  const hunksByPath = Map.groupBy(hunksOf(diff), ({ path }) => path);
  return ({ path, line }) => {
    if (!changed.has(path)) return false;
    return line === null || (hunksByPath.get(path)?.some((hunk) => holds(hunk, line)) ?? true);
  };
}
