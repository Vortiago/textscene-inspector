import { describe, expect, it, vi } from 'vitest';
import { FrameRows } from './frameRows.js';
import { RowBlock } from './rowBlock.js';
import { FrameRowStore, ROW_TEXELS, RowStore, TEXEL_WORDS, type RowRegion } from './rowStore.js';

const ROW_WORDS = ROW_TEXELS * TEXEL_WORDS;

/** The words of `rows`' texture, as the last write left them. */
const wordsOf = (rows: FrameRows) => (rows.texture.image as { data: Uint32Array }).data;

/** A block with no member, which only reads the rows of a frame. */
const emptyBlock = (store: RowStore = new FrameRowStore()) =>
  new RowBlock([], 'std430', () => undefined, store);

/** The first row `block` reads, once a read has placed it. */
const firstRowOf = (block: RowBlock) => (block['placed'] as RowRegion).firstRow;

describe('FrameRows.write', () => {
  it('writes the first buffer from the first texel', () => {
    const rows = new FrameRows(['first', 'second']);

    rows.write('first', new Uint32Array([1, 2, 3]));

    expect([...wordsOf(rows).subarray(0, 4)]).toEqual([1, 2, 3, 0]);
  });

  it('writes the second buffer from the row after the first', () => {
    const rows = new FrameRows(['first', 'second']);

    rows.write('second', new Uint32Array([4, 5]));

    expect([...wordsOf(rows).subarray(ROW_WORDS, ROW_WORDS + 3)]).toEqual([4, 5, 0]);
  });

  it('moves the buffers after one that grows, and keeps their words', () => {
    const rows = new FrameRows(['first', 'second']);
    rows.write('second', new Uint32Array([4, 5]));

    rows.write('first', new Uint32Array(ROW_WORDS + 1).fill(7));

    expect([...wordsOf(rows).subarray(2 * ROW_WORDS, 2 * ROW_WORDS + 3)]).toEqual([4, 5, 0]);
  });

  it('clears the words a shorter write leaves behind', () => {
    const rows = new FrameRows(['only']);
    rows.write('only', new Uint32Array([1, 2, 3]));

    rows.write('only', new Uint32Array([9]));

    expect([...wordsOf(rows).subarray(0, 3)]).toEqual([9, 0, 0]);
  });

  it('writes no word for an empty buffer (edge case)', () => {
    const rows = new FrameRows(['first', 'second']);

    rows.write('first', new Uint32Array(0));

    expect(wordsOf(rows).every((word) => word === 0)).toBe(true);
  });

  it('refuses a buffer it was not made for, and names those it holds', () => {
    const rows = new FrameRows(['first', 'second']);

    expect(() => rows.write('third', new Uint32Array(1))).toThrow(
      'expected a frame buffer of first, second, got third'
    );
  });
});

describe('FrameRows.show', () => {
  it("points each block at the rows of its buffer in the frame's texture", () => {
    const rows = new FrameRows(['first', 'second']);
    const [first, second] = [emptyBlock(), emptyBlock()];
    const reads = [vi.spyOn(first, 'readFrom'), vi.spyOn(second, 'readFrom')];

    rows.show(
      new Map([
        ['first', first],
        ['second', second],
      ])
    );

    expect(reads.map((read) => read.mock.calls)).toEqual([[[rows.texture, 0]], [[rows.texture, 1]]]);
  });

  it('leaves alone a buffer the program does not hold (edge case)', () => {
    const rows = new FrameRows(['first', 'second']);
    const second = emptyBlock();
    const read = vi.spyOn(second, 'readFrom');

    rows.show(new Map([['second', second]]));

    expect(read).toHaveBeenCalledOnce();
  });

  it('points a block at the row its buffer moved to', () => {
    const rows = new FrameRows(['first', 'second']);
    const second = emptyBlock();
    const read = vi.spyOn(second, 'readFrom');
    rows.write('first', new Uint32Array(ROW_WORDS + 1));

    rows.show(new Map([['second', second]]));

    expect(read).toHaveBeenCalledWith(rows.texture, 2);
  });

  it('keeps the rows of blocks that share a store when a later block takes its place', () => {
    const rows = new FrameRows(['first', 'second', 'third']);
    const store = new FrameRowStore();
    const blocks = [emptyBlock(store), emptyBlock(store), emptyBlock(store)];
    rows.write('first', new Uint32Array(ROW_WORDS + 1));

    rows.show(
      new Map([
        ['first', blocks[0]!],
        ['second', blocks[1]!],
        ['third', blocks[2]!],
      ])
    );

    expect(blocks.map(firstRowOf)).toEqual([0, 2, 3]);
  });
});
