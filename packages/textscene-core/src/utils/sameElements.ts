/**
 * Whether two lists match in order by `same`. Indexed, not `.every`: no closure for each call.
 * @canonical Compare two lists element by element
 */
export function sameElements<T>(
  a: ArrayLike<T>,
  b: ArrayLike<T>,
  same: (x: T, y: T) => boolean = isSame
): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (!same(a[index]!, b[index]!)) return false;
  return true;
}

const isSame = <T>(x: T, y: T) => x === y;
