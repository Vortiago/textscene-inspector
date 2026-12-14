import type * as THREE from 'three';

/** The two targets a tiled array alternates between, one holding the version the other reads. */
export type TilePair = [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];

// A dispatch runs at each glow level's size: eight extents keep Godot's seven levels and its gather.
const EXTENTS_PER_ARRAY = 8;

interface TileExtent {
  readonly columns: number;
  readonly rows: number;
  readonly layers: number | undefined;
  readonly pair: TilePair;
}

/** Each tiled array's target pairs by extent, freed past the bound in the order of their last use. */
export class TilePairs {
  private readonly pairs = new Map<string, TileExtent[]>();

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
        for (let i = index; i < entries.length - 1; i++) entries[i] = entries[i + 1]!;
        entries[entries.length - 1] = entry;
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
    const pair: TilePair = [tileOf(columns, rows, layers), tileOf(columns, rows, layers)];
    if (entries.length === EXTENTS_PER_ARRAY) disposePair(entries.shift()!.pair);
    entries.push({ columns, rows, layers, pair });
    return pair;
  }
}

function disposePair(pair: TilePair): void {
  pair[0].dispose();
  pair[1].dispose();
}
