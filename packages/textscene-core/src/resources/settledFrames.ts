import { COMMIT_FRAMES_AFTER_SETTLE } from './ResourceLoaderContext.js';

/**
 * @canonical The frames since a view last had load work in flight, and whether its consumers have committed
 */
export class SettledFrames {
  /** Written only by `advance`. */
  private count = 0;

  /** @perFrame once a frame */
  advance(isWorking: boolean): void {
    this.count = isWorking ? 0 : this.count + 1;
  }

  get hasSettled(): boolean {
    return this.framesToSettle === 0;
  }

  /** The frames without work from here to the one that settles. */
  get framesToSettle(): number {
    return Math.max(0, COMMIT_FRAMES_AFTER_SETTLE - this.count);
  }
}
