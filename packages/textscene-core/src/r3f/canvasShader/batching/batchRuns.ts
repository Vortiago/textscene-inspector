import { truncate } from '@textscene/utils/truncate';

/**
 * Replaces each run of joining `items` with what `merge` makes of `start` to `end`. Null keeps the run.
 * @perFrame
 */
export function mergeRuns<T>(
  items: T[],
  joins: (before: T, item: T) => boolean,
  merge: (items: readonly T[], start: number, end: number) => T | null
): void {
  let kept = 0;
  let start = 0;
  for (let index = 1; index <= items.length; index++) {
    if (index < items.length && joins(items[index - 1]!, items[index]!)) continue;
    const merged = index - start > 1 ? merge(items, start, index) : null;
    if (merged) items[kept++] = merged;
    else for (let at = start; at < index; at++) items[kept++] = items[at]!;
    start = index;
  }
  truncate(items, kept);
}
