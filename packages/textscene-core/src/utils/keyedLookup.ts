/**
 * The entry of a table that carries a key, found through an index built once for each table, so a
 * table with many lookups reads each entry once instead of a scan for each lookup.
 */

import { firstBy } from '@textscene/utils/byKey';
import { perObject } from '@textscene/utils/perObject';

/**
 * A lookup over tables that never change once looked up: the parser freezes the tables it hands
 * out. Each index is keyed on its table's identity, so a changed table would read the old entries.
 */
function keyedLookup<T, K, V>(
  indexed: (table: readonly T[]) => ReadonlyMap<K, V>
): (table: readonly T[], key: K) => V | undefined {
  const indexOf = perObject(indexed);
  return (table, key) => indexOf(table).get(key);
}

/**
 * The first entry of a table whose key is `key`, or undefined where none is.
 *
 * @canonical An entry by its key in a frozen table
 *   They build one Map for each table. `firstWith` caches `firstBy`, which indexes a list built in a call.
 */
export function firstWith<T, K>(keyOf: (entry: T) => K): (table: readonly T[], key: K) => T | undefined {
  return keyedLookup((table) => firstBy(table, keyOf));
}

/**
 * The last entry of a table whose key is `key`, or undefined where none is.
 *
 * @canonical An entry by its key in a frozen table
 */
export function lastWith<T, K>(keyOf: (entry: T) => K): (table: readonly T[], key: K) => T | undefined {
  return keyedLookup((table) => new Map(table.map((entry) => [keyOf(entry), entry])));
}

/**
 * The index of the first entry of a table whose key is `key`, or undefined where none is.
 *
 * @canonical An entry by its key in a frozen table
 */
export function firstIndexWith<T, K>(
  keyOf: (entry: T) => K
): (table: readonly T[], key: K) => number | undefined {
  const firstPairWith = keyedLookup((table: readonly T[]) =>
    firstBy(table.entries(), ([, entry]) => keyOf(entry))
  );
  return (table, key) => firstPairWith(table, key)?.[0];
}
