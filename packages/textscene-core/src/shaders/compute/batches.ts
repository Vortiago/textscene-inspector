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

/** A batch's bytes, and a mask that is 1 on each byte it stored to. */
export interface BatchBytes {
  readonly bytes: ArrayBuffer;
  readonly written: ArrayBuffer;
}

/** The bytes each batch stored over `original`; a later batch wins, as one run in group order would. */
export function mergedBytes(original: ArrayBuffer, parts: readonly BatchBytes[]): ArrayBuffer {
  const merged = new Uint8Array(original).slice();
  for (const part of parts) {
    const after = new Uint8Array(part.bytes);
    const written = new Uint8Array(part.written);
    for (let at = 0; at < merged.length; at++) if (written[at]) merged[at] = after[at]!;
  }
  return merged.buffer;
}
