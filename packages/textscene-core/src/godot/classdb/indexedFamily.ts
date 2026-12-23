import { indexedKeyRegex, type IndexParse } from './indexedKey.js';

/** The count property, or a null key and the line that sets a length that is no property. */
export type CountKey = { readonly key: string } | { readonly key: null; readonly cite: string };

/** What `_set` does with an index at or past the length: `dropped` refuses the write, `assigned` lands it. */
export interface OutOfBounds {
  readonly policy: 'dropped' | 'assigned';
  /** The engine `file:line` that decides the policy, and the grounding of a past-count rule's arm. */
  readonly at: string;
}

export interface IndexedFamily {
  /** The class that serialises the family. */
  readonly owner: string;
  /** The text before the index: `item_` for `item_0/text`, `bind/` for `bind/0/name`. */
  readonly prefix: string;
  readonly indexParse: IndexParse;
  readonly countKey: CountKey;
  readonly outOfBounds: OutOfBounds;
}

/** A family whose length a property of its own object sets. */
export type CountedFamily = IndexedFamily & { readonly countKey: { readonly key: string } };

/**
 * Identity at runtime. The `const` parameter keeps each literal (`'dropped'`, a null key), so derivations narrow on the declaration and a field left out does not compile.
 */
export function defineIndexedFamily<const F extends IndexedFamily>(family: F): F {
  return family;
}

/**
 * @canonical The key grammar of a declared indexed family: {@link indexedKeyRegex} of `<prefix>(#)<tail>`
 */
export function familyKeyRegex(family: IndexedFamily, tail: string): RegExp {
  return indexedKeyRegex(`^${family.prefix}(#)${tail}`, family.indexParse);
}
