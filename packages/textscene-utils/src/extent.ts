/** The largest of `values`, `-Infinity` for none. A loop: a spread call throws RangeError past about 10^5. */
export function maxOf(values: Iterable<number>): number {
  let largest = -Infinity;
  for (const value of values) {
    if (value > largest || Number.isNaN(value)) largest = value;
  }
  return largest;
}

/** The smallest of `values`, `Infinity` for none. A loop, for the reason `maxOf` gives. */
export function minOf(values: Iterable<number>): number {
  let smallest = Infinity;
  for (const value of values) {
    if (value < smallest || Number.isNaN(value)) smallest = value;
  }
  return smallest;
}
