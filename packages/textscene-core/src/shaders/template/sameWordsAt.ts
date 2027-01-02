/**
 * Compare every bit, including signs of zero and integer masks in float rows.
 * @canonical Compare a packed record with the words at a buffer offset
 * @perFrame
 */
export function sameWordsAt(
  held: Uint32Array,
  at: number,
  drawn: Uint32Array,
  count = drawn.length
): boolean {
  for (let index = 0; index < count; index++) if (held[at + index] !== drawn[index]) return false;
  return true;
}
