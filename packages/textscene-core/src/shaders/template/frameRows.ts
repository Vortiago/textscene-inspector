import type * as THREE from 'three';
import type { RowBlock } from './rowBlock.js';
import { RowStore, type RowRegion } from './rowStore.js';

/** The buffers a frame writes once for every program, by instance name, in one texture. */
export class FrameRows {
  private readonly store = new RowStore();
  private readonly regions: ReadonlyMap<string, RowRegion>;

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
    this.store.write(region, words);
  }

  /** Points each frame buffer of `buffers` at its rows in this texture. */
  show(buffers: ReadonlyMap<string, RowBlock>): void {
    // Placed first: placing a block lays out its store again, which resets the rows of blocks read before it.
    for (const name of this.regions.keys()) buffers.get(name)?.place();
    for (const [name, region] of this.regions)
      buffers.get(name)?.readFrom(this.texture, region.firstRow.value);
  }
}
