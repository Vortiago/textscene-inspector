import type * as THREE from 'three';

/** The two targets a tiled array alternates between, one holding the version the other reads. */
export type TilePair = [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];

// A dispatch runs at each glow level's size: eight extents keep Godot's seven levels and its gather.
const EXTENTS_PER_ARRAY = 8;

/** Each tiled array's target pairs by extent, freed past the bound in the order of their last use. */
export class TilePairs {
  private readonly pairs = new Map<string, TilePair>();

  /**
   * The pair of `array` at `extent`, made by `tileOf` with `layers` on first use.
   * @perFrame
   */
  pairFor<L>(
    array: string,
    extent: readonly [number, number],
    layers: L,
    tileOf: (columns: number, rows: number, layers: L) => THREE.WebGLRenderTarget
  ): TilePair {
    const columns = extent[0];
    const rows = extent[1];
    const key = `${array}:${columns}x${rows}`;
    const held = this.pairs.get(key);
    if (held) {
      this.pairs.delete(key);
      this.pairs.set(key, held);
      return held;
    }
    const pair: TilePair = [tileOf(columns, rows, layers), tileOf(columns, rows, layers)];
    this.pairs.set(key, pair);
    this.freePast(array);
    return pair;
  }

  dispose(): void {
    for (const pair of this.pairs.values()) pair.forEach((target) => target.dispose());
    this.pairs.clear();
  }

  /** @notPerFrame it runs only when a new extent makes a pair */
  private freePast(array: string): void {
    const keys = [...this.pairs.keys()].filter((key) => key.startsWith(`${array}:`));
    for (const key of keys.slice(0, Math.max(0, keys.length - EXTENTS_PER_ARRAY))) {
      this.pairs.get(key)!.forEach((target) => target.dispose());
      this.pairs.delete(key);
    }
  }
}
