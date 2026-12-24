import type { IsCovered } from '../../../../r3f/animation/usePushedWrites.js';

const isNeverCovered: IsCovered = () => false;

/** Stands for the pose at each key that was drawn once more: a node path holds no null character. */
const REDRAWN = '\0redrawn';

/** @canonical Tell which late writes of a held clip follow a pose that is covered, or that was redrawn */
export class LateWrites {
  /** Written by `queue`, cleared by a new pose: the key of the pose that queued each writer last. */
  private readonly sources = new Map<string, string>();
  /** Written only by `pass`, cleared by `begin`: what the write at each key follows. */
  private readonly followed = new Map<string, 'shown' | 'covered' | 'redrawn'>();
  /** Written only by `begin`. */
  private isCovered = isNeverCovered;
  /** Written by `begin` and `redraw`. */
  private isRedrawn = false;

  /** `landing` holds the key of the pose that each writer follows which a redraw found on its way. */
  constructor(private readonly landing = new Map<string, string>()) {}

  begin(isCovered: IsCovered = isNeverCovered): void {
    this.isCovered = isCovered;
    this.isRedrawn = false;
    this.followed.clear();
  }

  /** The clip draws a new pose, which also moves all that still follows an old one. */
  renew(): void {
    this.begin();
    this.sources.clear();
    this.landing.clear();
  }

  /** The clip draws its old pose once more: what moves until the next `begin` keeps its place. */
  redraw(): void {
    this.begin();
    this.isRedrawn = true;
  }

  /** An edit changed what gives the pose at `key`, so the redraw moves it. */
  move(key: string): void {
    this.followed.set(key, 'shown');
  }

  /** The pose at `source` moved the `writer`, which writes at a later flush. */
  queue(writer: string, source: string): void {
    this.sources.set(writer, this.isOld(source) ? REDRAWN : source);
  }

  write(writer: string, key: string): void {
    const live = this.landing.get(writer);
    if (live !== undefined) {
      this.landing.delete(writer);
      this.followed.set(key, this.isCovered(live) ? 'covered' : 'shown');
      return;
    }
    const source = this.sources.get(writer);
    if (source !== undefined) this.pass(source, key);
  }

  /** The writers among `queued` that follow a pose which moved, and the key of that pose. */
  onTheirWay(queued: Iterable<string>): Map<string, string> {
    const landing = new Map<string, string>();
    for (const writer of queued) {
      const source = this.landing.get(writer) ?? this.sources.get(writer);
      if (source !== undefined && source !== REDRAWN) landing.set(writer, source);
    }
    return landing;
  }

  /** The pose at `source` moves the one at `key` now. The last source decides. */
  pass(source: string, key: string): void {
    if (this.isOld(source)) this.followed.set(key, 'redrawn');
    else if (this.followed.get(source) === 'shown' || !this.isCovered(source))
      this.followed.set(key, 'shown');
    else this.followed.set(key, 'covered');
  }

  private isOld(source: string): boolean {
    const followed = this.followed.get(source);
    return source === REDRAWN || followed === 'redrawn' || (this.isRedrawn && followed !== 'shown');
  }

  isBehind(key: string): boolean {
    const followed = this.followed.get(key);
    return followed !== undefined && followed !== 'shown';
  }
}
