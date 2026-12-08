/**
 * Whether two lists match in order by `same`. Indexed, not `.every`: no closure for each call.
 * @canonical Compare two lists element by element
 * @perFrame
 */
export function sameElements<T>(
  a: ArrayLike<T>,
  b: ArrayLike<T>,
  same: (x: T, y: T) => boolean = isSame
): boolean {
  if (a.length !== b.length) return false;
  // Compared in place without `same`: a call boxes each 32-bit word past the small-integer range.
  if (same === isSame) return isEachIdentical(a, b);
  for (let index = 0; index < a.length; index++) if (!same(a[index]!, b[index]!)) return false;
  return true;
}

function isEachIdentical<T>(a: ArrayLike<T>, b: ArrayLike<T>): boolean {
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

const isSame = <T>(x: T, y: T) => x === y;
