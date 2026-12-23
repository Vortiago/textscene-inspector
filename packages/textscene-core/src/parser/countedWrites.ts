import type { CountedFamily } from '../godot/classdb/indexedFamily.js';
import {
  indexedElements,
  visitIndexedKey,
  type IndexParse,
  type LeafResolver,
} from '../godot/classdb/indexedKey.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import { propertyWrites } from './overridePropertyWrites.js';

type Write = readonly [key: string, value: string];

/**
 * `length` is the one at the write's line, and `keptBelow` the smallest from there on: a lower count cuts.
 * @canonical Visit each write beside a count property, and give the length its array ends with
 */
export function visitCountedWrites(
  properties: Record<string, string>,
  countKey: string,
  visit: (key: string, value: string, keptBelow: number, length: number) => void,
  after: (countText: string, length: number) => number = lengthAfter
): number {
  const runs: { length: number; writes: Write[] }[] = [{ length: 0, writes: [] }];
  for (const [key, value] of propertyWrites(properties)) {
    const run = runs.at(-1)!;
    if (key === countKey) runs.push({ length: after(value, run.length), writes: [] });
    else run.writes.push([key, value]);
  }
  const keptBelow = smallestFromEachOn(runs.map(({ length }) => length));
  runs.forEach(({ writes, length }, index) => {
    for (const [key, value] of writes) visit(key, value, keptBelow[index]!, length);
  });
  return runs.at(-1)!.length;
}

// item_list.cpp:527
function lengthAfter(countText: string, length: number): number {
  const count = fileInt32Argument(countText);
  return count === undefined || count < 0 ? length : count;
}

function smallestFromEachOn(lengths: readonly number[]): number[] {
  const smallest = [...lengths];
  for (let index = smallest.length - 2; index >= 0; index--) {
    smallest[index] = Math.min(smallest[index]!, smallest[index + 1]!);
  }
  return smallest;
}

interface CountedElements {
  length: number;
  elements: Map<number, Map<string, string>>;
}

/** @canonical The length and the elements a counted family holds: a write lands only where its array is long enough */
export function countedElements<P extends IndexParse>(
  properties: Record<string, string>,
  family: CountedFamily & { readonly indexParse: P },
  ...leafResolver: P extends 'to_int' ? [LeafResolver] : []
): CountedElements {
  const { prefix, indexParse, countKey } = family;
  const landed: Record<string, string> = {};
  const length = visitCountedWrites(properties, countKey.key, (key, value, keptBelow) =>
    visitIndexedKey(key, value, prefix, indexParse, (_key, _indexText, index) => {
      if (index < keptBelow) landed[key] = value;
    })
  );
  return { length, elements: indexedElements(landed, prefix, indexParse, ...leafResolver) };
}
