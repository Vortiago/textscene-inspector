import { VARIANT_TYPE as T } from './variantType';
import { NIL_VALUE, type VariantValue } from './variantValue';

// json.cpp:418-420 and variant.h:150.
const MAX_JSON_DEPTH = 1024;

// json.cpp:377-392 and :418-453.
export function jsonValueAsVariant(
  value: unknown,
  depth = 0,
  readEntries: (dictionary: object) => [string, unknown][] = Object.entries
): VariantValue {
  if (depth > MAX_JSON_DEPTH) throw new Error('JSON structure is too deep');
  if (typeof value === 'string') return { type: T.STRING, value };
  if (typeof value === 'number') return { type: T.FLOAT, value };
  if (typeof value === 'boolean') return { type: T.BOOL, value };
  if (Array.isArray(value)) {
    return {
      type: T.ARRAY,
      elements: value.map((entry) => jsonValueAsVariant(entry, depth + 1, readEntries)),
    };
  }
  if (value !== null && typeof value === 'object') {
    return {
      type: T.DICTIONARY,
      entries: readEntries(value).map(([key, entry]) => [
        { type: T.STRING, value: key },
        jsonValueAsVariant(entry, depth + 1, readEntries),
      ]),
    };
  }
  return NIL_VALUE;
}
