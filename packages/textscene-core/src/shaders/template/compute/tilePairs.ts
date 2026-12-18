import type * as THREE from 'three';
import { TILE_BYTES_AT_MOST } from './groupBatches.js';

/** The two targets a tiled array alternates between, one holding the version the other reads. */
export type TilePair = [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];

// A dispatch runs at each glow level's size: eight extents keep Godot's seven levels and its gather.
const EXTENTS_PER_ARRAY = 8;

/** A tile target's texel holds four floats. */
const TILE_TEXEL_BYTES = 16;

/** The bytes of a pair of tile targets of `layers` layers. */
export const pairBytes = (columns: number, rows: number, layers: number | undefined): number =>
  2 * columns * rows * (layers ?? 1) * TILE_TEXEL_BYTES;

interface TileExtent {
  readonly columns: number;
  readonly rows: number;
  readonly layers: number | undefined;
  readonly pair: TilePair;
  readonly bytes: number;
  /** The run that last used the pair, which frees no pair it uses. */
  lastRun: number;
  /** When the pair was last used, counted across every array. */
  lastUse: number;
}

/** Each tiled array's target pairs by extent, freed past the bound in the order of their last use. */
export class TilePairs {
  private readonly pairs = new Map<string, TileExtent[]>();
  private bytes = 0;
  private run = 0;
  private uses = 0;

  /** The bytes every pair this holds takes on the GPU. */
  get heldBytes(): number {
    return this.bytes;
  }

  /** Starts a run: the pairs it uses stay until the next run starts. */
  startRun(): void {
    this.run++;
  }

  /**
   * The pair of `array` at `extent`, made by `tileOf` with `layers` on first use.
   * @perFrame
   */
  pairFor<L extends number | undefined>(
    array: string,
    extent: readonly [number, number],
    layers: L,
    tileOf: (columns: number, rows: number, layers: L) => THREE.WebGLRenderTarget
  ): TilePair {
    const columns = extent[0];
    const rows = extent[1];
    const entries = this.pairs.get(array);
    if (entries) {
      for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index]!;
        if (entry.columns !== columns || entry.rows !== rows || entry.layers !== layers) continue;
        // eslint-disable-next-line work/nested-loop-spends-work -- the shift runs once, then the loop returns.
        for (let i = index; i < entries.length - 1; i++) entries[i] = entries[i + 1]!;
        entries[entries.length - 1] = entry;
        entry.lastRun = this.run;
        entry.lastUse = ++this.uses;
        return entry.pair;
      }
    }
    return this.createPair(array, columns, rows, layers, tileOf);
  }

  dispose(): void {
    for (const entries of this.pairs.values()) {
      for (const entry of entries) disposePair(entry.pair);
    }
    this.pairs.clear();
    this.bytes = 0;
  }

  /** @notPerFrame only the first use of an extent creates render targets */
  private createPair<L extends number | undefined>(
    array: string,
    columns: number,
    rows: number,
    layers: L,
    tileOf: (columns: number, rows: number, layers: L) => THREE.WebGLRenderTarget
  ): TilePair {
    let entries = this.pairs.get(array);
    if (!entries) {
      entries = [];
      this.pairs.set(array, entries);
    }
    if (entries.length === EXTENTS_PER_ARRAY) this.free(entries, entries[0]!);
    const bytes = pairBytes(columns, rows, layers);
    this.makeRoom(bytes);
    const pair: TilePair = [tileOf(columns, rows, layers), tileOf(columns, rows, layers)];
    entries.push({ columns, rows, layers, pair, bytes, lastRun: this.run, lastUse: ++this.uses });
    this.bytes += bytes;
    return pair;
  }

  /** Frees the pairs used longest ago, of any array, until `needed` more bytes fit the tile memory. */
  private makeRoom(needed: number): void {
    while (this.bytes + needed > TILE_BYTES_AT_MOST) {
      let oldest: { entries: TileExtent[]; entry: TileExtent } | undefined;
      // eslint-disable-next-line work/nested-loop-spends-work -- a run, not a compile: the pairs fit TILE_BYTES_AT_MOST.
      for (const entries of this.pairs.values())
        for (const entry of entries)
          if (entry.lastRun !== this.run && (!oldest || entry.lastUse < oldest.entry.lastUse))
            oldest = { entries, entry };
      if (!oldest) return;
      this.free(oldest.entries, oldest.entry);
    }
  }

  private free(entries: TileExtent[], entry: TileExtent): void {
    entries.splice(entries.indexOf(entry), 1);
    disposePair(entry.pair);
    this.bytes -= entry.bytes;
  }
}

function disposePair(pair: TilePair): void {
  pair[0].dispose();
  pair[1].dispose();
}
