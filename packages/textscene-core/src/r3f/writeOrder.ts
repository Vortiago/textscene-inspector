/** Written only by `nextWrite`. */
let writeCount = 0;

/**
 * The place of a write after all writes before it. Zero is before the first one.
 *
 * @canonical Order the samples of the mixers and the values of the push stores by one count
 * @perFrame
 */
export function nextWrite(): number {
  return ++writeCount;
}
