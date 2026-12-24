/** More than one frame writes, so that the count of a frame stays below its flush. */
const FRAME_WRITES = 2 ** 20;

/** Written only by `nextWrite` and `enterFrame`. */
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

/**
 * The frame that a caller is in, given the one that it entered last. The first caller of a frame starts it.
 *
 * @canonical Tell the writes of one frame from those of the next
 * @perFrame
 */
export function enterFrame(last: number): number {
  const present = Math.floor(writeCount / FRAME_WRITES);
  if (present > last) return present;
  writeCount = (last + 1) * FRAME_WRITES;
  return last + 1;
}

/**
 * The place of a relay whose driver wrote at `writtenAt`: after each sample of that frame.
 *
 * @canonical Order a relay after the samples of its frame
 * @perFrame
 */
export function flushedAt(writtenAt: number): number {
  // remote_transform_3d.cpp:118-126
  return writtenAt + FRAME_WRITES / 2;
}
