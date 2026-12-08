/**
 * Shortens `list` to `length`, keeping its storage for the next fill.
 * @canonical Shorten a reused array without dropping its storage
 */
export function truncate(list: unknown[], length: number): void {
  // Pops, not `length =`: V8 frees the storage of a length well under it, and the next fill builds it again.
  while (list.length > length) list.pop();
}
