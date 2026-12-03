/** Replaces each run of `items` whose neighbours join with the item `merge` makes of it, in place. Null keeps the run. */
export function mergeRuns<T>(
  items: T[],
  joins: (before: T, item: T) => boolean,
  merge: (run: readonly T[]) => T | null
): void {
  let kept = 0;
  let start = 0;
  for (let index = 1; index <= items.length; index++) {
    if (index < items.length && joins(items[index - 1]!, items[index]!)) continue;
    const merged = index - start > 1 ? merge(items.slice(start, index)) : null;
    if (merged) items[kept++] = merged;
    else for (let at = start; at < index; at++) items[kept++] = items[at]!;
    start = index;
  }
  items.length = kept;
}
