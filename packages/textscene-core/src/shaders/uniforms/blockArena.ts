import { roundUp } from '../template/blockLayout.js';
import { allocated, LEAST_UNIFORM_BLOCK_BYTES } from './uniformBuffer.js';

/** Room for 192 records or more. No page grows: an Adreno driver loses a copy that a drawn buffer feeds. */
const PAGE_BYTES = 64 * 1024;

/** A draw binds a whole block from a range's offset, so each page keeps one past its last range. */
const RANGE_BYTES = PAGE_BYTES - LEAST_UNIFORM_BLOCK_BYTES;

/** The bytes that hold a block's words: a buffer, the byte they start at, and how to give them back. */
export interface WordsPlace {
  readonly buffer: WebGLBuffer;
  readonly at: number;
  readonly remove: () => void;
}

/** Holds the words of blocks a draw fills in part, in pages that keep their place and size. */
export class BlockArena {
  private readonly alignment: number;
  private readonly pages: ArenaPage[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.alignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
  }

  /**
   * A range of `bytes` for a block of `blockBytes`, undefined until an upload: a reused one keeps its words.
   * @notPerFrame a block's words take a range once
   */
  place(bytes: number, blockBytes: number): WordsPlace {
    if (blockBytes > LEAST_UNIFORM_BLOCK_BYTES)
      throw new Error(`expected a block of at most ${LEAST_UNIFORM_BLOCK_BYTES} bytes, got ${blockBytes}`);
    const size = roundUp(bytes, this.alignment);
    for (const page of this.pages) {
      const range = page.take(size);
      if (range) return range;
    }
    const page = new ArenaPage(allocated(this.gl, PAGE_BYTES));
    this.pages.push(page);
    return page.take(size)!;
  }
}

/** One buffer of the arena and the ranges it has free. */
class ArenaPage {
  /** Written by `take` and `give`: where the next new range starts, and freed ranges by size. */
  private top = 0;
  private readonly freed = new Map<number, number[]>();
  /** Written by `take` and `give`: how many ranges hold words. */
  private held = 0;

  constructor(private readonly buffer: WebGLBuffer) {}

  /** A free range of `size`, or nothing when the page has no room. */
  take(size: number): WordsPlace | undefined {
    const at = this.freed.get(size)?.pop() ?? this.next(size);
    if (at === undefined) return undefined;
    this.held++;
    return { buffer: this.buffer, at, remove: () => this.give(at, size) };
  }

  private next(size: number): number | undefined {
    if (this.top + size > RANGE_BYTES) return undefined;
    const at = this.top;
    this.top += size;
    return at;
  }

  /** The last range given back frees the page for any size. */
  private give(at: number, size: number): void {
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
