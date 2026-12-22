import { hunksOf } from '../gitDiff.mjs';

/** A hunk that only removes has no line of its own: the line on each side of the gap stands for it. */
const holds = ({ start, count }, line) =>
  count > 0 ? line >= start && line < start + count : line === start || line === start + 1;

/**
 * Tells a place the change touches from one it left alone. A file with no hunk has no line left alone.
 *
 * @param {string} diff - `git diff -U0 --no-renames` output, uncoloured, with the `a/` and `b/` prefixes.
 */
export function changedLineTest(diff) {
  const hunksByPath = Map.groupBy(hunksOf(diff), ({ path }) => path);
  return ({ path, line }) =>
    line === null || (hunksByPath.get(path)?.some((hunk) => holds(hunk, line)) ?? true);
}
