import { nextWrite } from '../writeOrder';

/** @canonical Keep the place of a pose in the order of all writes, and the place of each part that moved on */
export class PosePlace {
  /** Written only by `renew`. Zero is before the first pose. */
  private last = 0;
  /** Written only by `renew` and `hold`. */
  private isKept = false;
  /** Written only by `moveOn`, cleared by `renew`: the later places by store key. */
  private readonly moved = new Map<string, number>();

  /** @perFrame */
  get writtenAt(): number {
    return this.last;
  }

  /**
   * Whether a pose that is drawn now is the one from before, drawn once more.
   * @perFrame
   */
  get isHeld(): boolean {
    return this.isKept;
  }

  /**
   * A new pose goes over all writes before it.
   * @perFrame
   */
  renew(): void {
    this.last = nextWrite();
    this.isKept = false;
    this.moved.clear();
  }

  /** @perFrame */
  hold(): void {
    this.isKept = true;
  }

  /** @perFrame */
  of(key: string): number {
    return this.moved.get(key) ?? this.last;
  }

  /**
   * What a held pose still moves at `key` goes over all writes before it.
   * @perFrame
   */
  moveOn(key: string): number {
    const writtenAt = nextWrite();
    this.moved.set(key, writtenAt);
    return writtenAt;
  }
}
