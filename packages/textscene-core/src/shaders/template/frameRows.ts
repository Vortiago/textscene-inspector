import type * as THREE from 'three';
import type { RowBlock } from './rowBlock.js';
import { texturePropertiesOf } from './drawnTextureBinding.js';
import { ROW_WORDS, TEXEL_WORDS, RowStore, type RowRegion } from './rowStore.js';

/** The buffers a frame writes once for every program, by instance name, in one texture. */
export class FrameRows {
  private readonly store = new RowStore();
  private readonly regions: ReadonlyMap<string, RowRegion>;
  private baseVersion = -1;
  private readonly dirty = { first: 0, end: 0 };

  /** `names` are every buffer a program holds apart as `frame`: an unwritten one reads one row of zeros. */
  constructor(names: Iterable<string>) {
    this.regions = new Map([...names].map((name) => [name, this.store.region()]));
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
    // Three uploads a range as exactly one row (r187 WebGLTextures.js:931-948).
    if (end === 0 || Math.floor(first / ROW_WORDS) !== Math.floor((end - 1) / ROW_WORDS)) {
      this.texture.clearUpdateRanges();
      return;
    }
    const ranges = this.texture.updateRanges;
    if (ranges.length === 0) this.baseVersion = before;
    const offset = region.firstRow * ROW_WORDS;
    const start = offset + Math.floor(first / TEXEL_WORDS) * TEXEL_WORDS;
    const limit = offset + Math.ceil(end / TEXEL_WORDS) * TEXEL_WORDS;
    // A draw that never samples these rows leaves its changes for the next draw.
    for (let index = 0; index < ranges.length; index++) {
      const range = ranges[index]!;
      if (Math.floor(range.start / ROW_WORDS) !== Math.floor(start / ROW_WORDS)) continue;
      const last = Math.max(range.start + range.count, limit);
      range.start = Math.min(range.start, start);
      range.count = last - range.start;
      return;
    }
    this.texture.addUpdateRange(start, limit - start);
  }

  /** Points each frame buffer of `buffers` at its rows in this texture. */
  show(buffers: ReadonlyMap<string, RowBlock>, renderer?: THREE.WebGLRenderer): void {
    if (this.texture.updateRanges.length > 0) {
      const held = renderer && texturePropertiesOf(renderer, this.texture);
      // A different context, a lost texture or a missed upload needs every row.
      if (!held?.__webglTexture || held.__version !== this.baseVersion) this.texture.clearUpdateRanges();
    }
    // Placed first: placing a block lays out its store again, which resets the rows of blocks read before it.
    for (const name of this.regions.keys()) buffers.get(name)?.place();
    for (const [name, region] of this.regions) buffers.get(name)?.readFrom(this.texture, region.firstRow);
  }
}
