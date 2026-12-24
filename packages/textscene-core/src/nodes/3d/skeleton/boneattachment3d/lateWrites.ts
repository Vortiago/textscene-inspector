import type { IsCovered } from '../../../../r3f/animation/usePushedWrites.js';

const isNeverCovered: IsCovered = () => false;

/** @canonical Tell which late writes of a held clip follow a pose that another driver shows */
export class LateWrites {
  /** Written only by `queue`: the store key of the pose that queued each writer last, by its path. */
  private readonly sources = new Map<string, string>();
  /** Written only by `pass`, cleared by `begin`. */
  private readonly shown = new Set<string>();
  /** Written only by `pass`, cleared by `begin`. */
  private readonly behind = new Set<string>();
  /** Written only by `begin`. */
  private isCovered = isNeverCovered;

  begin(isCovered: IsCovered = isNeverCovered): void {
    this.isCovered = isCovered;
    this.shown.clear();
    this.behind.clear();
  }

  /** The pose at `source` moved the `writer`, which writes at a later flush. */
  queue(writer: string, source: string): void {
    this.sources.set(writer, source);
  }

  write(writer: string, key: string): void {
    const source = this.sources.get(writer);
    if (source !== undefined) this.pass(source, key);
  }

  /** The pose at `source` moves the one at `key` now. The last source decides. */
  pass(source: string, key: string): void {
    const isShown = this.shown.has(source) || !this.isCovered(source);
    (isShown ? this.shown : this.behind).add(key);
    (isShown ? this.behind : this.shown).delete(key);
  }

  isBehind(key: string): boolean {
    return this.behind.has(key);
  }
}
