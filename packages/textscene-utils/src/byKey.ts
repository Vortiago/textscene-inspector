/**
 * `items` by the key of each, in the order each key first appears.
 * @canonical Group a list by a key
 */
export function groupedBy<Item, Key>(items: readonly Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * The first of `items` for each key, as `find` answers it, in the order each key first appears.
 * @canonical Index a list by a key, the first item winning
 *   For a list built in the call. A frozen table read many times uses core's `firstWith`, which caches.
 */
export function firstBy<Item, Key>(items: Iterable<Item>, keyOf: (item: Item) => Key): Map<Key, Item> {
  const firsts = new Map<Key, Item>();
  for (const item of items) {
    const key = keyOf(item);
    if (!firsts.has(key)) firsts.set(key, item);
  }
  return firsts;
}
