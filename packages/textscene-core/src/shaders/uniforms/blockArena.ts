import { deletionOf } from '../contextRestores.js';
import { allocated } from './uniformBuffer.js';
import { roundUp } from '../template/blockLayout.js';

/** Room for the tail block and about 190 single-record ranges before the first growth. */
const FIRST_BYTES = 64 * 1024;

/** A draw binds a whole block from a range's offset, so the buffer keeps a block past its last range. */
export class BlockArena {
  /** Changes when the arena grows: a caller rebinds a range of the new buffer. */
  buffer: WebGLBuffer;
  private readonly alignment: number;
  private bytes = FIRST_BYTES;
  /** Written by `place` and `release`: where the next new range starts, and freed ranges by size. */
  private top = 0;
  private readonly freed = new Map<number, number[]>();
  /** Written by `place` and `release`: how many ranges hold words. */
  private held = 0;
  /** The largest block a draw binds past an offset. */
  private tail = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.alignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
    this.buffer = allocated(gl, this.bytes);
  }

  /**
   * The offset of a range of `bytes`, undefined until an upload: a reused range keeps its old words.
   * @notPerFrame a block's words take a range once
   */
  place(bytes: number): number {
    this.held++;
    const size = roundUp(bytes, this.alignment);
    const reused = this.freed.get(size)?.pop();
    if (reused !== undefined) return reused;
    const at = this.top;
    this.top += size;
    this.fit();
    return at;
  }

  /** Gives back the range at `at` that `place` made for `bytes`. The last frees the space for any size. */
  release(at: number, bytes: number): void {
    this.held--;
    if (this.held === 0) {
      this.top = 0;
      this.freed.clear();
      return;
    }
    const size = roundUp(bytes, this.alignment);
    const ranges = this.freed.get(size);
    if (ranges) ranges.push(at);
    else this.freed.set(size, [at]);
  }

  /**
   * Keeps `bytes` past the last range, the size of a block a draw binds.
   * @perFrame
   */
  holdTail(bytes: number): void {
    if (bytes <= this.tail) return;
    this.tail = bytes;
    this.fit();
  }

  /**
   * Writes `length` words of `words` from word `from` at byte `at`.
   * @perFrame
   */
  upload(at: number, words: Uint32Array, from: number, length: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, at, words, from, length);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }

  /** Grows the buffer to hold every range and the tail, keeping what the ranges hold. */
  private fit(): void {
    const needed = this.top + this.tail;
    if (needed <= this.bytes) return;
    const heldBytes = this.bytes;
    while (this.bytes < needed) this.bytes *= 2;
    const { gl } = this;
    const grown = allocated(gl, this.bytes);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.buffer);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, grown);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, Math.min(this.top, heldBytes));
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    deletionOf(gl, 'deleteBuffer', this.buffer)();
    this.buffer = grown;
  }
}
