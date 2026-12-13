import type * as THREE from 'three';
import type { RowBlock } from './rowBlock.js';
import type { FrameChanges } from './drawnTextureBinding.js';
import { ROW_WORDS, TEXEL_WORDS, RowStore, type RowRegion } from './rowStore.js';

/** The buffers a frame writes once for every program, by instance name, in one texture. */
export class FrameRows {
  private readonly store = new RowStore();
  private readonly regions: ReadonlyMap<string, RowRegion>;
  private readonly dirty = { first: 0, end: 0 };
  private readonly changes: FrameChanges = {
    texture: this.store.texture,
    texelWords: TEXEL_WORDS,
    ranges: [],
    count: 0,
    baseVersion: -1,
  };

  /** `names` are every buffer a program holds apart as `frame`: an unwritten one reads one row of zeros. */
  constructor(names: Iterable<string>) {
    this.regions = new Map([...names].map((name) => [name, this.store.region()]));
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
    if (end === 0 || Math.floor(first / ROW_WORDS) !== Math.floor((end - 1) / ROW_WORDS)) {
      changes.count = 0;
      return;
    }
    if (!changes.count) changes.baseVersion = before;
    const offset = region.firstRow * ROW_WORDS;
    const start = offset + Math.floor(first / TEXEL_WORDS) * TEXEL_WORDS;
    const limit = offset + Math.ceil(end / TEXEL_WORDS) * TEXEL_WORDS;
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

  /** Points each frame buffer of `buffers` at its rows in this texture. */
  show(buffers: ReadonlyMap<string, RowBlock>): void {
    // Placed first: placing a block lays out its store again, which resets the rows of blocks read before it.
    for (const name of this.regions.keys()) buffers.get(name)?.place();
    for (const [name, region] of this.regions)
      buffers.get(name)?.readFrom(this.texture, region.firstRow, this.changes);
  }
}
