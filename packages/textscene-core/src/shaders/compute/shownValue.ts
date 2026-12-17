/** A caller's string longer than this is shown by its length, so a refusal message stays small. */
const SHOWN_CHARACTERS_AT_MOST = 64;

/** The kind of an object as `Object.prototype.toString` names it, which runs none of its own methods. */
const kindOf = (value: object): string => Object.prototype.toString.call(value).slice('[object '.length, -1);

/** A value a caller gave, for a refusal message: a primitive as it is, an object by its kind and length. */
export function shownValue(value: unknown): string {
  if (typeof value === 'string')
    return value.length <= SHOWN_CHARACTERS_AT_MOST ? value : `a string of ${value.length} characters`;
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
  const kind = kindOf(value);
  if (Array.isArray(value)) return `${kind} of ${value.length} elements`;
  if (ArrayBuffer.isView(value) && !(value instanceof DataView))
    return `${kind} of ${(value as unknown as ArrayLike<unknown>).length} elements`;
  return kind;
}
