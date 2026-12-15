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

/** The bytes each batch changed, over `original`; a later batch wins, as one run in group order would. */
export function mergedBytes(original: ArrayBuffer, parts: readonly ArrayBuffer[]): ArrayBuffer {
  const before = new Uint8Array(original);
  const merged = before.slice();
  for (const part of parts) {
    const after = new Uint8Array(part);
    for (let at = 0; at < merged.length; at++) if (after[at] !== before[at]) merged[at] = after[at]!;
  }
  return merged.buffer;
}
