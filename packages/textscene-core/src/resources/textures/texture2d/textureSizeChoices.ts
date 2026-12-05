import type { Texture2DSize } from '../../texture2DSize';

export type SizeAtLoad = Texture2DSize | TextureSizeChoices | null;

/** Pixel sizes left possible by a setter whose script constraint the host cannot check. */
export class TextureSizeChoices {
  private readonly smallest: Texture2DSize;
  private readonly widest: Texture2DSize[];

  constructor(readonly sizes: readonly Texture2DSize[]) {
    const sorted = [...sizes].sort((a, b) => b.x - a.x || b.y - a.y);
    this.smallest = { x: Infinity, y: Infinity };
    this.widest = [];
    for (const size of sorted) {
      this.smallest.x = Math.min(this.smallest.x, size.x);
      this.smallest.y = Math.min(this.smallest.y, size.y);
      // A wider and taller candidate already answers every rectangle this candidate can fit.
      if (!this.widest.length || size.y > this.widest[this.widest.length - 1]!.y) this.widest.push(size);
    }
  }

  fits(width: number, height: number): boolean | null {
    if (this.smallest.x >= width && this.smallest.y >= height) return true;
    let start = 0;
    let end = this.widest.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (this.widest[mid]!.x >= width) start = mid + 1;
      else end = mid;
    }
    return start > 0 && this.widest[start - 1]!.y >= height ? null : false;
  }
}

export function sizeFits(size: SizeAtLoad, width: number, height: number): boolean | null {
  if (size instanceof TextureSizeChoices) return size.fits(width, height);
  return size && size.x >= width && size.y >= height;
}
