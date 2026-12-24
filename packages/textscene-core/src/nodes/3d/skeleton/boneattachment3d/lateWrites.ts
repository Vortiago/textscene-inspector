import type { IsCovered } from '../../../../r3f/animation/usePushedWrites.js';

const isNeverCovered: IsCovered = () => false;

/** Stands for the pose at each key that was drawn once more: a node path holds no null character. */
const REDRAWN = '\0redrawn';

/** @canonical Tell which late writes of a held clip follow a pose that is covered, or that was redrawn */
export class LateWrites {
  /** Written only by `queue`: the store key of the pose that queued each writer last, by its path. */
  private readonly sources = new Map<string, string>();
  /** Written only by `pass`, cleared by `begin`: what the write at each key follows. */
  private readonly followed = new Map<string, 'shown' | 'covered' | 'redrawn'>();
  /** Written only by `begin`. */
  private isCovered = isNeverCovered;
  /** Written only by `begin` and `redraw`. */
  private isRedrawn = false;

  begin(isCovered: IsCovered = isNeverCovered): void {
    this.isCovered = isCovered;
    this.isRedrawn = false;
    this.followed.clear();
  }

  /** Each pose from here to the next `begin` is an old one. */
  redraw(): void {
    this.isRedrawn = true;
  }

  /** The pose at `source` moved the `writer`, which writes at a later flush. */
  queue(writer: string, source: string): void {
    const isOld = this.isRedrawn || this.followed.get(source) === 'redrawn';
    this.sources.set(writer, isOld ? REDRAWN : source);
  }

  write(writer: string, key: string): void {
    const source = this.sources.get(writer);
    if (source !== undefined) this.pass(source, key);
  }

  /** The pose at `source` moves the one at `key` now. The last source decides. */
  pass(source: string, key: string): void {
    const before = source === REDRAWN ? 'redrawn' : this.followed.get(source);
    if (before === 'redrawn') this.followed.set(key, 'redrawn');
    else this.followed.set(key, before === 'shown' || !this.isCovered(source) ? 'shown' : 'covered');
  }

  isBehind(key: string): boolean {
    const followed = this.followed.get(key);
    return followed !== undefined && followed !== 'shown';
  }
}
