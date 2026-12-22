import { roundUp } from '../template/blockLayout.js';
import { allocated, LEAST_UNIFORM_BLOCK_BYTES } from './uniformBuffer.js';

/** Fixed: an Adreno driver loses a buffer's copy while a draw of the frame reads it, so no page grows. */
const PAGE_BYTES = 64 * 1024;

/** A draw binds a whole block from a range's offset, so each page keeps one past its last range. */
const RANGE_BYTES = PAGE_BYTES - LEAST_UNIFORM_BLOCK_BYTES;

/** Part of a page: the buffer that holds it, and the byte it starts at. */
export interface ArenaRange {
  readonly buffer: WebGLBuffer;
  readonly at: number;
}

/** Holds the words of blocks a draw fills in part, in pages that keep their place and size. */
export class BlockArena {
  private readonly alignment: number;
  private readonly pages: ArenaPage[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.alignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
  }

  /**
   * A range of `bytes`, undefined until an upload: a reused range keeps its old words.
   * @notPerFrame a block's words take a range once
   */
  place(bytes: number): ArenaRange {
    const size = roundUp(bytes, this.alignment);
    for (const page of this.pages) {
      const at = page.take(size);
      if (at !== undefined) return { buffer: page.buffer, at };
    }
    if (size > RANGE_BYTES) throw new Error(`expected a range of at most ${RANGE_BYTES} bytes, got ${bytes}`);
    const page = new ArenaPage(allocated(this.gl, PAGE_BYTES));
    this.pages.push(page);
    return { buffer: page.buffer, at: page.take(size)! };
  }

  /**
   * Gives back `range`, which `place` made for `bytes`.
   * @notPerFrame a block's words give their range back once
   */
  release({ buffer, at }: ArenaRange, bytes: number): void {
    this.pages.find((page) => page.buffer === buffer)?.give(at, roundUp(bytes, this.alignment));
  }
}

/** One buffer of the arena and the ranges it has free. */
class ArenaPage {
  /** Written by `take` and `give`: where the next new range starts, and freed ranges by size. */
  private top = 0;
  private readonly freed = new Map<number, number[]>();
  /** Written by `take` and `give`: how many ranges hold words. */
  private held = 0;

  constructor(readonly buffer: WebGLBuffer) {}

  /** The start of a free range of `size`, or nothing when the page has no room. */
  take(size: number): number | undefined {
    const at = this.freed.get(size)?.pop() ?? this.next(size);
    if (at !== undefined) this.held++;
    return at;
  }

  private next(size: number): number | undefined {
    if (this.top + size > RANGE_BYTES) return undefined;
    const at = this.top;
    this.top += size;
    return at;
  }

  /** The last range given back frees the page for any size. */
  give(at: number, size: number): void {
    this.held--;
    if (this.held === 0) {
      this.top = 0;
      this.freed.clear();
      return;
    }
    const ranges = this.freed.get(size);
    if (ranges) ranges.push(at);
    else this.freed.set(size, [at]);
  }
}
