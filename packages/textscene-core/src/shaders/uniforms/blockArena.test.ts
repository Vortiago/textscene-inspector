import { describe, expect, it, vi } from 'vitest';
import { BlockArena } from './blockArena.js';
import { LEAST_UNIFORM_BLOCK_BYTES } from './uniformBuffer.js';

/** A WebGL 2 context that records the bytes of each store it allocates. */
function contextOf(alignment = 256) {
  const stores = new Map<object, number>();
  let bound: object | null = null;
  const gl = {
    canvas: new EventTarget(),
    UNIFORM_BUFFER: 0x8a11,
    DYNAMIC_DRAW: 0x88e8,
    UNIFORM_BUFFER_OFFSET_ALIGNMENT: 0x8a34,
    getParameter: () => alignment,
    createBuffer: () => ({}),
    deleteBuffer: vi.fn(),
    bindBuffer: (_target: number, buffer: object | null) => (bound = buffer),
    bufferData: (_target: number, bytes: number) => stores.set(bound!, bytes),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, stores, deleted: gl.deleteBuffer };
}

const PAGE_BYTES = 65_536;

/** Ranges of one surface's record each, more than one page holds. */
const placedInPages = (arena: BlockArena) => Array.from({ length: 1000 }, () => placed(arena, 176));

const placed = (arena: BlockArena, bytes: number) => arena.place(bytes, LEAST_UNIFORM_BLOCK_BYTES);

describe('BlockArena', () => {
  it('places each range at the next offset the alignment allows', () => {
    const arena = new BlockArena(contextOf(64).gl);

    expect([placed(arena, 16), placed(arena, 100), placed(arena, 16)].map(({ at }) => at)).toEqual([
      0, 64, 192,
    ]);
  });

  it('keeps a whole block past every range inside a page, however many ranges it holds', () => {
    const { gl, stores } = contextOf();

    const ranges = placedInPages(new BlockArena(gl));

    for (const { buffer, at } of ranges)
      expect(at + LEAST_UNIFORM_BLOCK_BYTES).toBeLessThanOrEqual(stores.get(buffer)!);
    expect(new Set(stores.values())).toEqual(new Set([PAGE_BYTES]));
  });

  it('refuses a block larger than the room a page keeps past its last range', () => {
    const arena = new BlockArena(contextOf().gl);

    expect(() => arena.place(176, LEAST_UNIFORM_BLOCK_BYTES + 16)).toThrow(
      'expected a block of at most 16384 bytes, got 16400'
    );
  });

  it('gives no two ranges the same bytes', () => {
    const { gl, stores } = contextOf();

    const ranges = placedInPages(new BlockArena(gl));

    const pages = [...stores.keys()];
    const places = ranges.map(({ buffer, at }) => `${pages.indexOf(buffer)}:${at}`);
    expect(new Set(places).size).toBe(ranges.length);
  });

  it('deletes no page while the arena holds ranges, as an earlier draw of the frame may read it', () => {
    const { gl, deleted } = contextOf();

    placedInPages(new BlockArena(gl));

    expect(deleted).not.toHaveBeenCalled();
  });

  it('places a removed range again for the next range of its size', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const first = placed(arena, 16);
    placed(arena, 16);

    first.remove();

    const { buffer, at } = placed(arena, 16);
    expect({ buffer, at }).toEqual({ buffer: first.buffer, at: first.at });
  });

  it('places a range of any size at the start of a page once every range of it is removed', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const ranges = [placed(arena, 16), placed(arena, 16)];

    for (const range of ranges) range.remove();

    expect([placed(arena, 100), placed(arena, 16)].map(({ at }) => at)).toEqual([0, 128]);
  });
});
