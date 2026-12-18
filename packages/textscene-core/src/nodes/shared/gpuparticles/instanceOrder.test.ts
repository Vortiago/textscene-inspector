import { describe, expect, it } from 'vitest';
import { orderByLifetime, orderByReverseLifetime, orderScratch, sortRowsByKey } from './instanceOrder';

function drawn(scratch: { rows: Int32Array }, count: number): number[] {
  return Array.from(scratch.rows.subarray(0, count));
}

describe('orderScratch', () => {
  it('holds a place for each particle of the amount', () => {
    const scratch = orderScratch(5);
    expect([scratch.rows.length, scratch.keys.length, scratch.spare.length]).toEqual([5, 5, 5]);
  });
});

describe('orderByLifetime', () => {
  it('draws the oldest particle first, from the slot after the phase', () => {
    const scratch = orderScratch(4);
    orderByLifetime({ phase: 0.5, indices: Int32Array.of(0, 1, 2, 3) }, 4, scratch);
    expect(drawn(scratch, 4)).toEqual([3, 0, 1, 2]);
  });

  it('orders only the live rows', () => {
    const scratch = orderScratch(4);
    orderByLifetime({ phase: 0.5, indices: Int32Array.of(1, 3) }, 4, scratch);
    expect(drawn(scratch, 2)).toEqual([1, 0]);
  });
});

describe('orderByReverseLifetime', () => {
  it('draws the newest particle first', () => {
    const scratch = orderScratch(4);
    orderByReverseLifetime({ phase: 0.5, indices: Int32Array.of(0, 1, 2, 3) }, 4, scratch);
    expect(drawn(scratch, 4)).toEqual([2, 1, 0, 3]);
  });
});

describe('sortRowsByKey', () => {
  it('sorts an odd count by ascending key', () => {
    const scratch = orderScratch(5);
    scratch.keys.set([4, 1, 3, 0, 2]);
    sortRowsByKey(scratch, 5);
    expect(drawn(scratch, 5)).toEqual([3, 1, 4, 2, 0]);
  });

  it('keeps the index order of equal keys', () => {
    const scratch = orderScratch(4);
    scratch.keys.set([1, 0, 1, 0]);
    sortRowsByKey(scratch, 4);
    expect(drawn(scratch, 4)).toEqual([1, 3, 0, 2]);
  });

  it('leaves the rows alone for no live particle', () => {
    const scratch = orderScratch(2);
    scratch.rows.set([7, 7]);
    sortRowsByKey(scratch, 0);
    expect(drawn(scratch, 2)).toEqual([7, 7]);
  });
});
