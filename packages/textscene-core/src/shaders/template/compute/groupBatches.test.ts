import { describe, expect, it } from 'vitest';
import { batchPointRanges, batchRowsOf, canBatch, TILE_BYTES_AT_MOST } from './groupBatches.js';

/** Tiles of 16 bytes a group, one texel high, laid out a row of groups to a target row. */
const footprintOf = ([x, y, z]: readonly [number, number, number]) => ({
  bytes: x * y * z * 16,
  width: x,
  height: y * z,
});

describe('batchRowsOf', () => {
  it('runs a dispatch whose tiles fit in one go', () => {
    expect(batchRowsOf(footprintOf, [64, 64, 1], 16384)).toBeUndefined();
  });

  it('takes as many rows of groups as the tile memory holds', () => {
    const groupsX = 4096;
    expect(batchRowsOf(footprintOf, [groupsX, 8192, 1], 1 << 20)).toBe(TILE_BYTES_AT_MOST / (groupsX * 16));
  });

  it('takes as many rows as the device texture holds', () => {
    expect(batchRowsOf(footprintOf, [16, 100, 1], 40)).toBe(40);
  });

  it('refuses a dispatch whose one row of groups is wider than the device texture', () => {
    expect(batchRowsOf(footprintOf, [100, 100, 1], 40)).toBe(0);
  });
});

describe('canBatch', () => {
  it('batches a tile, a scatter and a pass of one image layer', () => {
    const array = { name: 'a', length: 4, elementType: 'float' } as const;
    expect(canBatch({ kind: 'tile', phase: 0, ordinal: 0, array })).toBe(true);
    expect(canBatch({ kind: 'scatter', images: ['a'], ordinal: 0 })).toBe(true);
    expect(canBatch({ kind: 'image', name: 'a' })).toBe(true);
  });

  it('runs a pass of every layer whole', () => {
    expect(canBatch({ kind: 'image', name: 'a', isEachLayer: true })).toBe(false);
  });
});

describe('batchPointRanges', () => {
  it('takes the rows of a batch from each layer of invocations of its groups', () => {
    const ranges: number[] = [];
    const count = batchPointRanges({ z: 1, firstRow: 2, rows: 3 }, [4, 10, 2], [8, 2, 2], false, ranges);
    const columns = 4 * 8;
    const rows = 10 * 2;
    expect(ranges.slice(0, count * 2)).toEqual([
      columns * (2 * 2 + rows * 2),
      columns * 3 * 2,
      columns * (2 * 2 + rows * 3),
      columns * 3 * 2,
    ]);
  });

  it('takes the groups of a batch where a point stands for a group', () => {
    const ranges: number[] = [];
    expect(batchPointRanges({ z: 1, firstRow: 2, rows: 3 }, [4, 10, 2], [8, 2, 2], true, ranges)).toBe(1);
    expect(ranges).toEqual([4 * (2 + 10), 4 * 3]);
  });
});
