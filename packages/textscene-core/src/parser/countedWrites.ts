import type { CountedFamily } from '../godot/classdb/indexedFamily.js';
import {
  indexedElements,
  visitIndexedKey,
  type IndexParse,
  type LeafResolver,
} from '../godot/classdb/indexedKey.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import { propertyWrites } from './overridePropertyWrites.js';

/** @canonical Visit each write with the length that a count property gives its array at that line, 0 above the count */
export function visitCountedWrites(
  properties: Record<string, string>,
  countKey: string,
  visit: (key: string, value: string, length: number) => void
): void {
  let length = 0;
  for (const [key, value] of propertyWrites(properties)) {
    if (key === countKey) length = lengthAfter(value, length);
    else visit(key, value, length);
  }
}

// item_list.cpp:527
function lengthAfter(countText: string, length: number): number {
  const count = fileInt32Argument(countText);
  return count === undefined || count < 0 ? length : count;
}

/** @canonical The elements a counted family holds: a write lands only where its array is long enough at that line */
export function countedElements<P extends IndexParse>(
  properties: Record<string, string>,
  family: CountedFamily & { readonly indexParse: P },
  ...leafResolver: P extends 'to_int' ? [LeafResolver] : []
): Map<number, Map<string, string>> {
  const { prefix, indexParse, countKey } = family;
  const landed: Record<string, string> = {};
  visitCountedWrites(properties, countKey.key, (key, value, length) =>
    visitIndexedKey(key, value, prefix, indexParse, (_key, _indexText, index) => {
      if (index < length) landed[key] = value;
    })
  );
  return indexedElements(landed, prefix, indexParse, ...leafResolver);
}
