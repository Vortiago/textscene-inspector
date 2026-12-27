import { describe, expect, it, vi } from 'vitest';
import type { NodeFrame } from 'three/webgpu';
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
    const held = { __webglTexture: {}, __version: rows.texture.version };
    rows.texture.onUpdate?.(rows.texture);
    const ranges: { start: number; count: number }[] = [];
    const data = wordsOf(rows).slice();
    const store = new FrameRowStore();
    const blocks = new Map([...rows['regions'].keys()].map((key) => [key, emptyBlock(store)]));
    rows.show(blocks);
    const program = { getUniforms: () => ({ map: { sampler: { cache: [2] } } }) };
    const material = {};
    const props = { currentProgram: program, uniforms: { sampler: store.node } };
    const upload = vi.fn(
      (
        _target: number,
        _level: number,
        x: number,
        y: number,
        width: number,
        height: number,
        _format: number,
        _type: number,
        source: Uint32Array,
        start: number
      ) => {
        const count = width * 4;
        expect(height).toBe(1);
        expect(y * ROW_WORDS + x * 4).toBe(start);
        ranges.push({ start, count });
        data.set(source.subarray(start, start + count), start);
      }
    );
    const gl = { texSubImage2D: upload, TEXTURE0: 100, TEXTURE_2D: 3553 };
    const state = { activeTexture: vi.fn(), bindTexture: vi.fn(), pixelStorei: vi.fn() };
    const renderer = {
      properties: { get: (obj: unknown) => (obj === material ? props : held) },
      state,
      getContext: () => gl,
    };
    let renderId = 0;
    const draw = () =>
      store.node.update({ renderer, material, renderId: ++renderId } as unknown as NodeFrame);
    return { draw, ranges, data, held, upload, state, props };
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
    renderer.draw();
    expect(renderer.ranges).toEqual([
      { start: 4 * ROW_WORDS, count: 8 },
      { start: 5 * ROW_WORDS, count: 4 },
    ]);
    expect(wordsOf(rows)[4 * ROW_WORDS + 4]).toBe(0);
  });

  it('accumulates changes that have not reached a draw yet', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(2));
    rows.write('lights', new Uint32Array(9).fill(1));
    renderer.draw();
    expect(renderer.ranges).toEqual([{ start: 4 * ROW_WORDS, count: 12 }]);
  });

  it('uploads only the texel holding an interior edit, even when its input array is reused', () => {
    const { rows } = setup();
    const lights = new Uint32Array(56 * 64).fill(1);
    rows.write('lights', lights);
    const renderer = afterUpload(rows);
    lights[56 * 27 + 7] = 13;
    rows.write('lights', lights);
    renderer.draw();
    expect(renderer.ranges).toEqual([{ start: 4 * ROW_WORDS + 56 * 27 + 4, count: 4 }]);
  });

  it('leaves an unchanged prefix and suffix of a multi-row buffer on the device', () => {
    const { rows, renderer } = setup();
    const words = new Uint32Array(ROW_WORDS * 4).fill(3);
    words[2 * ROW_WORDS + 2] = 7;
    words[2 * ROW_WORDS + 9] = 8;
    rows.write('cluster', words);
    renderer.draw();
    expect(renderer.ranges).toEqual([{ start: 2 * ROW_WORDS, count: 12 }]);
  });

  it('clears a non-zero tail even if every remaining input word is the same', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(1, 2, 3, 4));
    renderer.draw();
    expect(renderer.ranges).toEqual([{ start: 4 * ROW_WORDS + 4, count: 4 }]);
    expect(wordsOf(rows)[4 * ROW_WORDS + 4]).toBe(0);
  });

  it('uploads just two texels when a cluster edit straddles a row boundary', () => {
    const { rows, renderer } = setup();
    const words = new Uint32Array(ROW_WORDS * 4).fill(3);
    words[ROW_WORDS - 1] = 7;
    words[ROW_WORDS] = 8;
    rows.write('cluster', words);
    renderer.draw();
    expect(renderer.ranges).toEqual([
      { start: ROW_WORDS - 4, count: 4 },
      { start: ROW_WORDS, count: 4 },
    ]);
    expect(renderer.data.subarray(0, words.length)).toEqual(words);
  });

  it('merges a split edit with a pending write and clears the tail in the next row', () => {
    const { rows } = setup();
    const words = new Uint32Array(ROW_WORDS + 5).fill(3);
    rows.write('lights', words);
    const renderer = afterUpload(rows);
    words[ROW_WORDS - 9] = 1;
    rows.write('lights', words);
    rows.write('lights', words.subarray(0, ROW_WORDS - 1));
    renderer.draw();
    const boundary = 5 * ROW_WORDS;
    expect(renderer.ranges).toEqual([
      { start: boundary - 12, count: 12 },
      { start: boundary, count: 8 },
    ]);
    expect(renderer.data[boundary - 9]).toBe(1);
    expect(renderer.data[boundary - 2]).toBe(3);
    expect(renderer.data.subarray(boundary - 1, boundary + 5)).toEqual(new Uint32Array(6));
  });

  it('leaves a change across three rows to a full upload', () => {
    const { rows, renderer } = setup();
    const words = new Uint32Array(ROW_WORDS * 4).fill(3);
    words[ROW_WORDS - 1] = 7;
    words[2 * ROW_WORDS] = 8;
    rows.write('cluster', words);
    renderer.draw();
    expect(renderer.ranges).toEqual([]);
    expect(renderer.held.__version).not.toBe(rows.texture.version);
  });

  it('unites pending writes that touch different texels of the same row in reverse order', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(1, 2, 3, 4, 0));
    rows.write('lights', Uint32Array.of(8, 2, 3, 4, 0));
    renderer.draw();
    expect(renderer.ranges).toEqual([{ start: 4 * ROW_WORDS, count: 8 }]);
  });

  it('leaves no partial ranges on the shared texture even when a draw skips the row node', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(2));
    expect(rows.texture.updateRanges).toEqual([]);
    renderer.draw();
    expect(renderer.upload).toHaveBeenCalledOnce();
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('activates the sampler unit when a cached binding needs no rebind', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(2));
    renderer.draw();
    expect(renderer.state.activeTexture).toHaveBeenCalledWith(102);
  });

  it('falls back to a full upload when another renderer missed an edit', () => {
    const { rows, renderer } = setup();
    const other = afterUpload(rows);
    rows.write('lights', Uint32Array.of(2));
    renderer.draw();
    rows.write('decals', Uint32Array.of(3));
    other.draw();
    expect(other.upload).not.toHaveBeenCalled();
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('discards the pending ranges if an upload fails', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(8));
    vi.mocked(renderer.upload).mockImplementationOnce(() => {
      throw new Error('lost context');
    });
    expect(() => renderer.draw()).toThrow('lost context');
    expect(rows.texture.updateRanges).toEqual([]);
    rows.write('lights', Uint32Array.of(7));
    renderer.draw();
    expect(renderer.upload).toHaveBeenCalledOnce();
  });

  it('keeps the full upload after a multi-row change followed by a short write', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(3));
    rows.write('cluster', new Uint32Array(ROW_WORDS * 4).fill(4));
    rows.write('decals', Uint32Array.of(2));
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
  });

  it('requires a full upload when a region grows another row', () => {
    const { rows, renderer } = setup();
    rows.write('lights', new Uint32Array(ROW_WORDS + 1).fill(5));
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
  });

  it('requires a full upload on the first draw', () => {
    const rows = new FrameRows(['lights']);
    const renderer = afterUpload(rows);
    rows.write('lights', Uint32Array.of(1));
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
  });

  it('requires a full upload when the context loses its texture', () => {
    const { rows, renderer } = setup();
    Reflect.deleteProperty(renderer.held, '__webglTexture');
    rows.write('lights', Uint32Array.of(2));
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
  });

  it('uses a normal full upload if no sampler is known yet', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(3));
    Reflect.deleteProperty(renderer.props, 'currentProgram');
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('clears skipped ranges when three uploads the entire texture before the row node runs', () => {
    const { rows, renderer } = setup();
    rows.write('lights', Uint32Array.of(3));
    rows.texture.onUpdate?.(rows.texture);
    renderer.draw();
    expect(renderer.upload).not.toHaveBeenCalled();
    expect(rows.texture.updateRanges).toEqual([]);
  });

  it('reconstructs the complete texture after skipped draws, resizes and context switches', () => {
    const names = ['cluster', 'spots', 'probes'];
    const rows = new FrameRows(names);
    const contexts = [afterUpload(rows), afterUpload(rows)];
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
      const slot = next(contexts.length);
      const device = contexts[slot]!;
      device.ranges.length = 0;
      device.draw();
      expect(rows.texture.updateRanges).toEqual([]);
      for (const { start, count } of device.ranges) {
        expect(start % 4).toBe(0);
        expect(count % 4).toBe(0);
        expect((start % ROW_WORDS) + count).toBeLessThanOrEqual(ROW_WORDS);
      }
      if (next(4) === 0) continue;
      // A full upload happens on the next texture bind if the renderer still lacks this version.
      if (device.held.__version !== rows.texture.version) contexts[slot] = afterUpload(rows);
      const data = wordsOf(rows);
      expect(contexts[slot]!.data.length).toBe(data.length);
      expect(contexts[slot]!.data.every((word, i) => word === data[i])).toBe(true);
    }
  });
});

describe('FrameRows.show', () => {
  it('looks up replacement program blocks and reads their current rows after a resize', () => {
    const rows = new FrameRows(['first', 'second']);
    const initial = emptyBlock();
    const firstRead = vi.spyOn(initial, 'readFrom');
    const blocks = new Map([['second', initial]]);
    rows.show(blocks);
    expect(firstRowOf(initial)).toBe(1);
    const replacement = emptyBlock();
    blocks.set('second', replacement);
    rows.write('first', new Uint32Array(ROW_WORDS * 2 + 1));
    rows.show(blocks);
    expect(firstRowOf(replacement)).toBe(3);
    blocks.clear();
    rows.show(blocks);
    expect(firstRead).toHaveBeenCalledOnce();
  });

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

    expect(reads.map((read) => read.mock.calls[0]!.slice(0, 2))).toEqual([
      [rows.texture, 0],
      [rows.texture, 1],
    ]);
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

    expect(read).toHaveBeenCalledWith(rows.texture, 2, expect.objectContaining({ texture: rows.texture }));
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
