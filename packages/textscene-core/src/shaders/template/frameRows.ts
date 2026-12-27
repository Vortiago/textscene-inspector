import type * as THREE from 'three';
import type { RowBlock } from './rowBlock.js';
import type { FrameChanges } from './drawnTextureBinding.js';
import { ROW_WORDS, TEXEL_WORDS, RowStore, type RowRegion } from './rowStore.js';

/** The buffers a frame writes once for every program, by instance name, in one texture. */
export class FrameRows {
  private readonly store = new RowStore();
  private readonly regions: ReadonlyMap<string, RowRegion>;
  private readonly ordered: readonly (readonly [string, RowRegion])[];
  private readonly dirty = { first: 0, end: 0 };
  private readonly changes: FrameChanges = {
    texture: this.store.texture,
    ranges: [],
    count: 0,
    baseVersion: -1,
  };

  /** `names` are every buffer a program holds apart as `frame`: an unwritten one reads one row of zeros. */
  constructor(names: Iterable<string>) {
    this.regions = new Map([...names].map((name) => [name, this.store.region()]));
    this.ordered = [...this.regions];
    // A normal three upload consumed every pending write, even when a program skipped its draw hook.
    this.texture.onUpdate = () => {
      this.changes.count = 0;
    };
  }

  get texture(): THREE.DataTexture {
    return this.store.texture;
  }

  /** Writes buffer `name`'s words from its first row. */
  write(name: string, words: Uint32Array): void {
    const region = this.regions.get(name);
    if (!region)
      throw new Error(`expected a frame buffer of ${[...this.regions.keys()].join(', ')}, got ${name}`);
    const before = this.texture.version;
    if (!this.store.write(region, words, this.dirty)) return;
    const { first, end } = this.dirty;
    const changes = this.changes;
    // Split across one boundary. More would turn a camera move into one upload per touched row.
    const boundary = (Math.floor(first / ROW_WORDS) + 1) * ROW_WORDS;
    if (end === 0 || end > boundary + ROW_WORDS) {
      changes.count = 0;
      return;
    }
    if (!changes.count) changes.baseVersion = before;
    const offset = region.firstRow * ROW_WORDS;
    const start = offset + Math.floor(first / TEXEL_WORDS) * TEXEL_WORDS;
    const limit = offset + Math.ceil(end / TEXEL_WORDS) * TEXEL_WORDS;
    if (end > boundary) {
      this.mark(start, offset + boundary);
      this.mark(offset + boundary, limit);
    } else this.mark(start, limit);
  }

  /** Combine pending changes in the same row, keeping each WebGL upload within the row. */
  private mark(start: number, limit: number): void {
    const changes = this.changes;
    for (let index = 0; index < changes.count; index++) {
      const range = changes.ranges[index]!;
      if (Math.floor(range.start / ROW_WORDS) !== Math.floor(start / ROW_WORDS)) continue;
      const last = Math.max(range.start + range.count, limit);
      range.start = Math.min(range.start, start);
      range.count = last - range.start;
      return;
    }
    const range = (changes.ranges[changes.count] ??= { start: 0, count: 0 });
    changes.count++;
    range.start = start;
    range.count = limit - start;
  }

  /** @perFrame */
  show(buffers: ReadonlyMap<string, RowBlock>): void {
    const { ordered } = this;
    // Placed first: placing a block lays out its store again, which resets the rows of blocks read before it.
    for (let i = 0; i < ordered.length; i++) buffers.get(ordered[i]![0])?.place();
    for (let i = 0; i < ordered.length; i++) {
      const entry = ordered[i]!;
      buffers.get(entry[0])?.readFrom(this.texture, entry[1].firstRow, this.changes);
    }
  }
}
