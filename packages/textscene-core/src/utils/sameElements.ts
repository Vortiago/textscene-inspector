/**
 * Whether two lists hold the same elements in the same order, each pair compared with `same`,
 * which is `===` unless given.
 */
export function sameElements<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean = (x, y) => x === y
): boolean {
  return a.length === b.length && a.every((element, index) => same(element, b[index]!));
}

/** Whether two lists hold the same values in the same order by `===`, with no closure a call. */
export function sameValues<T>(a: ArrayLike<T>, b: ArrayLike<T>): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}
