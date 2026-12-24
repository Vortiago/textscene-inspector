import type { IsCovered } from '../../../../r3f/animation/usePushedWrites.js';

const isNeverCovered: IsCovered = () => false;

/** @canonical Tell which late writes of a held clip stay below the other drivers */
export class LateWrites {
  /** Written by `queue`, cleared by a new pose: the key of the pose that queued each writer last. */
  private readonly sources = new Map<string, string>();
  /** Written by `pass` and `move`, cleared by `begin`: what the write at each key follows. */
  private readonly followed = new Map<string, 'shown' | 'behind'>();
  /** Written only by `begin`. */
  private isCovered = isNeverCovered;
  /** Written by `begin` and `redraw`. */
  private isRedrawn = false;

  begin(isCovered: IsCovered = isNeverCovered): void {
    this.isCovered = isCovered;
    this.isRedrawn = false;
    this.followed.clear();
  }

  /** The clip draws a new pose, which also moves all that still follows an old one. */
  renew(): void {
    this.begin();
    this.sources.clear();
  }

  /** The clip draws its old pose once more, so all keeps its place that follows no moved pose. */
  redraw(isCovered: IsCovered): void {
    this.begin(isCovered);
    this.isRedrawn = true;
  }

  /** An edit changed what gives the pose at `key`, so the redraw moves it. */
  move(key: string): void {
    this.followed.set(key, this.isCovered(key) ? 'behind' : 'shown');
  }

  /** The pose at `source` moved the `writer`, which writes at a later flush. */
  queue(writer: string, source: string): void {
    this.sources.set(writer, source);
  }

  write(writer: string, key: string): void {
    const source = this.sources.get(writer);
    if (source !== undefined) this.pass(source, key);
  }

  /** The pose at `source` moves the one at `key` now. The last source decides, but for a moved pose. */
  pass(source: string, key: string): void {
    const isShown = this.isRedrawn ? this.isShown(key) : !this.isCovered(source);
    this.followed.set(key, isShown || this.isShown(source) ? 'shown' : 'behind');
  }

  private isShown(key: string): boolean {
    return this.followed.get(key) === 'shown';
  }

  isBehind(key: string): boolean {
    const followed = this.followed.get(key);
    return followed ? followed === 'behind' : this.isRedrawn;
  }
}
