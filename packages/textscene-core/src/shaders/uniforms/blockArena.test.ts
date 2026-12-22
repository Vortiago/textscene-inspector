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

describe('BlockArena', () => {
  it('places each range at the next offset the alignment allows', () => {
    const arena = new BlockArena(contextOf(64).gl);

    expect([arena.place(16), arena.place(100), arena.place(16)].map(({ at }) => at)).toEqual([0, 64, 192]);
  });

  it('keeps a whole block past every range inside a page, however many ranges it holds', () => {
    const { gl, stores } = contextOf();
    const arena = new BlockArena(gl);

    const ranges = Array.from({ length: 1000 }, () => arena.place(176));

    for (const { buffer, at } of ranges)
      expect(at + LEAST_UNIFORM_BLOCK_BYTES).toBeLessThanOrEqual(stores.get(buffer)!);
    expect(new Set(stores.values())).toEqual(new Set([PAGE_BYTES]));
  });

  it('gives no two ranges the same bytes', () => {
    const arena = new BlockArena(contextOf().gl);
    const pages = new Map<WebGLBuffer, Set<number>>();

    for (let count = 0; count < 1000; count++) {
      const { buffer, at } = arena.place(176);
      const starts = pages.get(buffer) ?? new Set();
      pages.set(buffer, starts.add(at));
    }

    expect([...pages.values()].reduce((sum, starts) => sum + starts.size, 0)).toBe(1000);
  });

  it('deletes no page while the arena holds ranges, as an earlier draw of the frame may read it', () => {
    const { gl, deleted } = contextOf();
    const arena = new BlockArena(gl);

    for (let count = 0; count < 1000; count++) arena.place(176);

    expect(deleted).not.toHaveBeenCalled();
  });

  it('places a released range again for the next range of its size', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const first = arena.place(16);
    arena.place(16);

    arena.release(first, 16);

    expect(arena.place(16)).toEqual(first);
  });

  it('places a range of any size at the start of a page once every range of it is released', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const [first, second] = [arena.place(16), arena.place(16)];

    arena.release(first, 16);
    arena.release(second, 16);

    expect([arena.place(100), arena.place(16)].map(({ at }) => at)).toEqual([0, 128]);
  });
});
