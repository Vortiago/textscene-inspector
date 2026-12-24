import type { IsCovered } from '../../../../r3f/animation/usePushedWrites.js';

const isNeverCovered: IsCovered = () => false;

/** Stands for the pose at each key that was drawn once more: a node path holds no null character. */
const REDRAWN = '\0redrawn';

/** @canonical Tell which late writes of a held clip follow a pose that is covered, or that was redrawn */
export class LateWrites {
  /** Written by `queue`, cleared by `renew`: the key of the pose that queued each writer last. */
  private readonly sources = new Map<string, string>();
  /** Written only by `pass`, cleared by `begin`: what the write at each key follows. */
  private readonly followed = new Map<string, 'shown' | 'covered' | 'redrawn'>();
  /** Written only by `begin`. */
  private isCovered = isNeverCovered;
  /** Written only by `redraw` and `renew`. */
  private isRedrawn = false;

  begin(isCovered: IsCovered = isNeverCovered): void {
    this.isCovered = isCovered;
    this.followed.clear();
  }

  /** Each move until `renew` is an old one, also the turn of a modifier that starts again. */
  redraw(): void {
    this.isRedrawn = true;
  }

  /** The clip draws a new pose, which also moves all that still follows a redrawn one. */
  renew(): void {
    this.isRedrawn = false;
    this.sources.clear();
  }

  /** The pose at `source` moved the `writer`, which writes at a later flush. */
  queue(writer: string, source: string): void {
    this.sources.set(writer, this.isOld(source) ? REDRAWN : source);
  }

  write(writer: string, key: string): void {
    const source = this.sources.get(writer);
    if (source !== undefined) this.pass(source, key);
  }

  /** The pose at `source` moves the one at `key` now. The last source decides. */
  pass(source: string, key: string): void {
    if (this.isOld(source)) this.followed.set(key, 'redrawn');
    else if (this.followed.get(source) === 'shown' || !this.isCovered(source))
      this.followed.set(key, 'shown');
    else this.followed.set(key, 'covered');
  }

  private isOld(source: string): boolean {
    return this.isRedrawn || source === REDRAWN || this.followed.get(source) === 'redrawn';
  }

  isBehind(key: string): boolean {
    const followed = this.followed.get(key);
    return followed !== undefined && followed !== 'shown';
  }
}
