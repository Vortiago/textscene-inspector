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
  it('takes each byte a batch stored, the later batch last', () => {
    const merged = mergedBytes([
      { bytes: bytes(2, 1, 5, 1), written: bytes(1, 0, 1, 0) },
      { bytes: bytes(1, 3, 6, 1), written: bytes(0, 1, 1, 0) },
    ]);
    expect([...new Uint8Array(merged)]).toEqual([2, 3, 6, 1]);
  });

  it('takes a later store of the original value over an earlier change', () => {
    const merged = mergedBytes([
      { bytes: bytes(5), written: bytes(1) },
      { bytes: bytes(0), written: bytes(1) },
    ]);
    expect([...new Uint8Array(merged)]).toEqual([0]);
  });

  it('merges a mask that is not a whole number of words', () => {
    const merged = mergedBytes([
      { bytes: bytes(0, 0, 0, 0, 0, 0), written: bytes(0, 0, 0, 0, 0, 0) },
      { bytes: bytes(0, 0, 0, 0, 7, 8), written: bytes(0, 0, 0, 0, 1, 1) },
    ]);
    expect([...new Uint8Array(merged)]).toEqual([0, 0, 0, 0, 7, 8]);
  });

  it('keeps the first batch for a binding the program never stores to', () => {
    const merged = mergedBytes([
      { bytes: bytes(4, 4), written: undefined },
      { bytes: bytes(4, 4), written: undefined },
    ]);
    expect([...new Uint8Array(merged)]).toEqual([4, 4]);
  });
});
