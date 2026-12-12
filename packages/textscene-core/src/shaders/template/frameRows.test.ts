import { describe, expect, it, vi } from 'vitest';
import type { WebGLRenderer } from 'three';
import { FrameRows } from './frameRows.js';
import { RowBlock } from './rowBlock.js';
import { FrameRowStore, ROW_WORDS, RowStore, type RowRegion } from './rowStore.js';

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

  it('moves the last written values when a writer has reused its input for another buffer', () => {
    const rows = new FrameRows(['cluster', 'lights', 'decals']);
    const words = Uint32Array.of(5, 1);
    rows.write('lights', words);
    words[0] = 7;
    rows.write('decals', words);
    rows.write('cluster', new Uint32Array(ROW_WORDS + 1));
    expect(wordsOf(rows)[2 * ROW_WORDS]).toBe(5);
    expect(wordsOf(rows)[3 * ROW_WORDS]).toBe(7);
  });

  it('refuses a buffer it was not made for, and names those it holds', () => {
    const rows = new FrameRows(['first', 'second']);

    expect(() => rows.write('third', new Uint32Array(1))).toThrow(
      'expected a frame buffer of first, second, got third'
    );
  });
});

describe('FrameRows uploads', () => {
  function afterUpload(rows: FrameRows) {
    const properties = { __webglTexture: {}, __version: rows.texture.version };
    rows.texture.clearUpdateRanges();
    return { properties: { get: () => properties } } as unknown as WebGLRenderer;
  }

  function setup() {
    const rows = new FrameRows(['cluster', 'lights', 'decals']);
    rows.write('cluster', new Uint32Array(ROW_WORDS * 4).fill(3));
    rows.write('lights', Uint32Array.of(1, 2, 3, 4, 5));
    rows.show(new Map());
    const renderer = afterUpload(rows);
    return { rows, renderer };
  }

  it('uploads touched texels including the tail of a shorter write, leaving the cluster alone', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(7));
    rows.write('lights', Uint32Array.of(8));
    rows.write('decals', Uint32Array.of(6, 7));
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([
      { start: 4 * ROW_WORDS, count: 8 },
      { start: 5 * ROW_WORDS, count: 4 },
    ]);
    expect(wordsOf(rows)[4 * ROW_WORDS + 4]).toBe(0);
  });

  it('accumulates changes that have not reached a draw yet', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(2));
    rows.show(new Map(), renderer);
    rows.write('lights', new Uint32Array(9).fill(1));
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([{ start: 4 * ROW_WORDS, count: 12 }]);
  });

  it('uploads only the texel holding an interior edit, even when its input array is reused', () => {
    const { rows } = setup();
    const lights = new Uint32Array(56 * 64).fill(1);
    rows.write('lights', lights);
    const renderer = afterUpload(rows);
    lights[56 * 27 + 7] = 13;
    rows.write('lights', lights);
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([{ start: 4 * ROW_WORDS + 56 * 27 + 4, count: 4 }]);
  });

  it('leaves an unchanged prefix and suffix of a multi-row buffer on the device', () => {
    const { rows, renderer } = setup();
    const words = new Uint32Array(ROW_WORDS * 4).fill(3);
    words[2 * ROW_WORDS + 2] = 7;
    words[2 * ROW_WORDS + 9] = 8;
    rows.write('cluster', words);
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([{ start: 2 * ROW_WORDS, count: 12 }]);
  });

  it('clears a non-zero tail even if every remaining input word is the same', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(1, 2, 3, 4));
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([{ start: 4 * ROW_WORDS + 4, count: 4 }]);
    expect(wordsOf(rows)[4 * ROW_WORDS + 4]).toBe(0);
  });

  it('falls back if the first and last changed words straddle a row boundary', () => {
    const { rows, renderer } = setup();
    const words = new Uint32Array(ROW_WORDS * 4).fill(3);
    words[ROW_WORDS - 1] = 7;
    words[ROW_WORDS] = 8;
    rows.write('cluster', words);
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('unites pending writes that touch different texels of the same row in reverse order', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(1, 2, 3, 4, 0));
    rows.write('lights', Uint32Array.of(8, 2, 3, 4, 0));
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([{ start: 4 * ROW_WORDS, count: 8 }]);
  });

  it('falls back to a full upload when another renderer missed an edit', () => {
    const { rows, renderer } = setup();
    const other = afterUpload(rows);
    rows.write('lights', Uint32Array.of(2));
    rows.show(new Map(), renderer);
    const current = afterUpload(rows);
    rows.write('decals', Uint32Array.of(3));
    rows.show(new Map(), current);
    expect(rows.texture.updateRanges).toHaveLength(1);
    rows.show(new Map(), other);
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('uploads everything on growth or a multi-row change, even with another write after it', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(3));
    rows.write('cluster', new Uint32Array(ROW_WORDS * 4).fill(4));
    rows.write('decals', Uint32Array.of(2));
    rows.show(new Map(), renderer);
    expect(rows.texture.updateRanges).toEqual([]);
    const current = afterUpload(rows);
    rows.write('lights', new Uint32Array(ROW_WORDS + 1).fill(5));
    rows.show(new Map(), current);
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('uploads everything for the first draw, after context loss or without renderer state', () => {
    const rows = new FrameRows(['lights']);
    const fresh = { properties: { get: () => ({}) } } as unknown as WebGLRenderer;
    rows.write('lights', Uint32Array.of(1));
    rows.show(new Map(), fresh);
    expect(rows.texture.updateRanges).toEqual([]);
    const renderer = afterUpload(rows);
    rows.write('lights', Uint32Array.of(2));
    rows.show(new Map(), renderer);
    rows.show(new Map(), fresh);
    expect(rows.texture.updateRanges).toEqual([]);
    rows.write('lights', Uint32Array.of(3));
    rows.show(new Map());
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('reconstructs the complete texture after skipped draws, resizes and context switches', () => {
    const names = ['cluster', 'spots', 'probes'];
    const rows = new FrameRows(names);
    const contexts = [0, 1].map(() => ({ data: new Uint32Array(0), renderer: afterUpload(rows) }));
    const inputs = names.map(() => new Uint32Array(0));
    let seed = 727;
    function next(limit: number) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * limit);
    }

    for (let step = 0; step < 256; step++) {
      const index = next(names.length);
      if (!inputs[index]!.length || next(7) === 0) inputs[index] = new Uint32Array(next(ROW_WORDS * 3));
      const words = inputs[index]!;
      if (words.length) words[next(words.length)] = step + 1;
      rows.write(names[index]!, words);
      const device = contexts[next(contexts.length)]!;
      rows.show(new Map(), device.renderer);
      if (next(4) === 0) continue;
      const data = wordsOf(rows);
      if (!rows.texture.updateRanges.length) device.data = data.slice();
      for (const { start, count } of rows.texture.updateRanges) {
        expect(start % 4).toBe(0);
        expect(count % 4).toBe(0);
        expect((start % ROW_WORDS) + count).toBeLessThanOrEqual(ROW_WORDS);
        device.data.set(data.subarray(start, start + count), start);
      }
      device.renderer = afterUpload(rows);
      expect(device.data.length).toBe(data.length);
      expect(device.data.every((word, i) => word === data[i])).toBe(true);
    }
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
