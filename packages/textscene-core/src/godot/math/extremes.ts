/**
 * The largest of `values`, `-Infinity` for none. A loop: a spread call throws RangeError past about 10^5.
 * @canonical The largest number of an iterable, without a spread call
 */
export function maxOf(values: Iterable<number>): number {
  let largest = -Infinity;
  for (const value of values) largest = Math.max(largest, value);
  return largest;
}

/**
 * The smallest of `values`, `Infinity` for none. A loop, for the reason `maxOf` gives.
 * @canonical The smallest number of an iterable, without a spread call
 */
export function minOf(values: Iterable<number>): number {
  let smallest = Infinity;
  for (const value of values) smallest = Math.min(smallest, value);
  return smallest;
}
