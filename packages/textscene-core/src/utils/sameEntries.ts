type Entries = ReadonlyMap<unknown, unknown>;
type IsEqual = (x: never, y: never) => boolean;

/** Written only by `sameEntries`, which puts back the maps of a call around it, and by its `visit`. */
let other: Entries = new Map();
let isEqual: IsEqual = isSameValue;
let areSame = true;

/** @perFrame */
function isSameValue(x: unknown, y: unknown): boolean {
  return x === y;
}

/** @perFrame */
function visit(value: unknown, key: unknown): void {
  areSame &&= other.has(key) && isEqual(other.get(key) as never, value as never);
}

/**
 * Whether two maps hold the same keys, with the same values by `equal`, which defaults to `===`.
 *
 * @canonical Compare two maps by their entries, with no garbage
 * @perFrame
 */
export function sameEntries<K, V>(
  a: ReadonlyMap<K, V>,
  b: ReadonlyMap<K, V>,
  equal: (x: V, y: V) => boolean = isSameValue
): boolean {
  if (a.size !== b.size) return false;
  const outerOther = other;
  const outerEqual = isEqual;
  other = a;
  isEqual = equal as IsEqual;
  areSame = true;
  b.forEach(visit);
  other = outerOther;
  isEqual = outerEqual;
  return areSame;
}
