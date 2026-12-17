import type { GroupRange } from './cpu/runDispatch.js';

/** `total` workgroups as at most `count` contiguous ranges, in order. */
export function groupBatches(total: number, count: number): GroupRange[] {
  const batches = Math.max(1, Math.min(count, total));
  const size = Math.floor(total / batches);
  const longer = total % batches;
  const ranges: GroupRange[] = [];
  for (let batch = 0, first = 0; batch < batches; batch++) {
    const end = first + size + (batch < longer ? 1 : 0);
    ranges.push({ first, end });
    first = end;
  }
  return ranges;
}

/** A batch's bytes, and a mask that is 1 on each byte it stored to; nothing where it never stores. */
export interface BatchBytes {
  readonly bytes: ArrayBuffer;
  readonly written: ArrayBuffer | undefined;
}

/** Copies each byte of `after` that `written` marks into `merged`, a word at once where all four are. */
function copyWritten(merged: Uint8Array, after: Uint8Array, written: ArrayBuffer): void {
  const length = Math.min(merged.length, written.byteLength);
  const mask = new Uint8Array(written, 0, length);
  const wordCount = length >> 2;
  const marks = new Uint32Array(written, 0, wordCount);
  const mergedWords = new Uint32Array(merged.buffer, merged.byteOffset, wordCount);
  const afterWords = new Uint32Array(after.buffer, after.byteOffset, wordCount);
  for (let word = 0; word < wordCount; word++) {
    const mark = marks[word]!;
    if (mark === 0) continue;
    if (mark === ALL_MARKED) mergedWords[word] = afterWords[word]!;
    else for (let at = word * 4; at < word * 4 + 4; at++) if (mask[at]) merged[at] = after[at]!;
  }
  for (let at = wordCount * 4; at < length; at++) if (mask[at]) merged[at] = after[at]!;
}

/** Four mask bytes of 1, read as one little-endian word. */
const ALL_MARKED = 0x01010101;

/** The first batch's bytes, changed in place by each later batch's stores, which win as in group order. */
export function mergedBytes(parts: readonly BatchBytes[]): ArrayBuffer {
  const merged = new Uint8Array(parts[0]!.bytes);
  for (const part of parts.slice(1))
    if (part.written) copyWritten(merged, new Uint8Array(part.bytes), part.written);
  return parts[0]!.bytes;
}
