import { describe, expect, it, vi } from 'vitest';
import { BlockArena } from './blockArena.js';

/** A WebGL 2 context that keeps each buffer's bytes, so a test reads what a range holds. */
function contextOf(alignment = 256) {
  const stores = new Map<object, Uint8Array>();
  const bound = new Map<number, object | null>();
  const gl = {
    canvas: new EventTarget(),
    UNIFORM_BUFFER: 0x8a11,
    COPY_READ_BUFFER: 0x8f36,
    COPY_WRITE_BUFFER: 0x8f37,
    DYNAMIC_DRAW: 0x88e8,
    UNIFORM_BUFFER_OFFSET_ALIGNMENT: 0x8a34,
    getParameter: () => alignment,
    createBuffer: vi.fn(() => ({})),
    deleteBuffer: vi.fn((buffer: object) => stores.delete(buffer)),
    bindBuffer: (target: number, buffer: object | null) => bound.set(target, buffer),
    bufferData: (target: number, bytes: number) => stores.set(bound.get(target)!, new Uint8Array(bytes)),
    bufferSubData: (target: number, at: number, data: Uint32Array, from: number, length: number) =>
      stores.get(bound.get(target)!)!.set(new Uint8Array(data.buffer, from * 4, length * 4), at),
    copyBufferSubData: (read: number, write: number, from: number, to: number, bytes: number) =>
      stores.get(bound.get(write)!)!.set(stores.get(bound.get(read)!)!.subarray(from, from + bytes), to),
  };
  const wordsAt = (buffer: WebGLBuffer, at: number, count: number) => [
    ...new Uint32Array(stores.get(buffer)!.slice(at, at + count * 4).buffer),
  ];
  const sizeOf = (buffer: WebGLBuffer) => stores.get(buffer)!.byteLength;
  return { gl: gl as unknown as WebGL2RenderingContext, wordsAt, sizeOf, deleted: gl.deleteBuffer };
}

describe('BlockArena', () => {
  it('places each range at the next offset the alignment allows', () => {
    const arena = new BlockArena(contextOf(64).gl);

    expect(arena.place(16)).toBe(0);
    expect(arena.place(100)).toBe(64);
    expect(arena.place(16)).toBe(192);
  });

  it('keeps a whole block of the tail past the last range, so a bind of the block stays inside', () => {
    const { gl, sizeOf } = contextOf(64);
    const arena = new BlockArena(gl);

    const at = arena.place(16);
    arena.holdTail(1024);

    expect(sizeOf(arena.buffer)).toBeGreaterThanOrEqual(at + 1024);
  });

  it('places a released range again for the next range of its size', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const first = arena.place(16);
    arena.place(16);

    arena.release(first, 16);

    expect(arena.place(16)).toBe(first);
  });

  it('places a range of any size at the start once every range is released', () => {
    const arena = new BlockArena(contextOf(64).gl);
    const [first, second] = [arena.place(16), arena.place(16)];

    arena.release(first, 16);
    arena.release(second, 16);

    expect([arena.place(100), arena.place(16)]).toEqual([0, 128]);
  });

  it('keeps every range it holds when it grows into a new buffer', () => {
    const { gl, wordsAt, deleted } = contextOf(64);
    const arena = new BlockArena(gl);
    const at = arena.place(16);
    arena.upload(at, new Uint32Array([7, 8, 9, 10]), 0, 4);
    const before = arena.buffer;

    for (let count = 0; count < 300; count++) arena.place(256);

    expect(arena.buffer).not.toBe(before);
    expect(deleted).toHaveBeenCalledWith(before);
    expect(wordsAt(arena.buffer, at, 4)).toEqual([7, 8, 9, 10]);
  });

  it('uploads words into the range', () => {
    const { gl, wordsAt } = contextOf(64);
    const arena = new BlockArena(gl);
    arena.place(16);
    const at = arena.place(32);

    arena.upload(at + 8, new Uint32Array([1, 2, 3, 4]), 1, 2);

    expect(wordsAt(arena.buffer, at, 4)).toEqual([0, 0, 2, 3]);
  });
});
