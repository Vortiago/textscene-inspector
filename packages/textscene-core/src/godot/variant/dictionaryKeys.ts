import { VARIANT_TYPE } from './variantType.js';
import type { VariantValue } from './variantValue.js';

/** `guard` is the `file:line` where the setter refuses a Dictionary without `key`. */
export interface RequiredKey {
  readonly key: string;
  readonly guard: string;
}

// variant.cpp:3396-3406
function isStringKey(entry: VariantValue, key: string): boolean {
  return (
    (entry.type === VARIANT_TYPE.STRING || entry.type === VARIANT_TYPE.STRING_NAME) && entry.value === key
  );
}

/** @canonical The value under a string key of a decoded Dictionary, or undefined. */
export function dictionaryField(value: VariantValue, key: string): VariantValue | undefined {
  if (value.type !== VARIANT_TYPE.DICTIONARY) return undefined;
  return value.entries.find(([entry]) => isStringKey(entry, key))?.[1];
}

/** @canonical The first key a setter requires that a decoded value lacks. A value of another type lacks each. */
export function missingKey(value: VariantValue, required: readonly RequiredKey[]): RequiredKey | undefined {
  return required.find(({ key }) => dictionaryField(value, key) === undefined);
}
