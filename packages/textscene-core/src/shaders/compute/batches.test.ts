import { describe, expect, it } from 'vitest';
import { groupBatches, mergedBytes } from './batches.js';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe('groupBatches', () => {
  it('splits the groups into contiguous ranges, the first ones a group longer', () => {
    expect(groupBatches(10, 3)).toEqual([
      { first: 0, end: 4 },
      { first: 4, end: 7 },
      { first: 7, end: 10 },
    ]);
  });

  it('gives no empty range when there are fewer groups than batches', () => {
    expect(groupBatches(2, 4)).toEqual([
      { first: 0, end: 1 },
      { first: 1, end: 2 },
    ]);
  });
});

describe('mergedBytes', () => {
  it('takes each byte a batch changed, the later batch last', () => {
    const original = bytes(1, 1, 1, 1);
    const merged = mergedBytes(original, [bytes(2, 1, 5, 1), bytes(1, 3, 6, 1)]);
    expect([...new Uint8Array(merged)]).toEqual([2, 3, 6, 1]);
  });

  it('leaves the original as it was', () => {
    const original = bytes(1, 1);
    mergedBytes(original, [bytes(2, 2)]);
    expect([...new Uint8Array(original)]).toEqual([1, 1]);
  });
});
