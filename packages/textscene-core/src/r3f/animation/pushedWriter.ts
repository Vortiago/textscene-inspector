import type { PushStore } from '../contexts/pushStore';
import type { PlaybackStep, PushedClip } from './usePushedWrites';

/** @canonical Write what a clip samples to a push store, and let a held sample go on */
export class PushedWriter<T> {
  /** Written only by `take`, `hold` and `drop`: the keys that have a value of this writer in the store. */
  private readonly keys = new Set<string>();
  /** Written only by `sample` and `release`. */
  private readonly sampled = new Map<string, T>();
  /** Written only by `sample` and `release`. A reader of the sample sets its `needsFrame`. */
  private step: PlaybackStep | null = null;

  constructor(private readonly store: PushStore<T>) {}

  /** @perFrame */
  get isEmpty(): boolean {
    return this.keys.size === 0;
  }

  /**
   * Whether this driver has a value at `key`, also under the value of another one.
   * @perFrame
   */
  has(key: string): boolean {
    return this.keys.has(key);
  }

  /** @perFrame */
  write(clip: PushedClip<T>, time: number, isMovingBack: boolean, step: PlaybackStep): void {
    this.sample(clip, time, isMovingBack, step);
    this.sampled.forEach(this.take);
    this.keys.forEach(this.dropUnsampled);
  }

  /**
   * Moves what still changes over the held sample, under the values of a driver that wrote since.
   * @perFrame
   */
  advanceHeld(clip: PushedClip<T>, time: number, isMovingBack: boolean, delta: number): void {
    // skeleton_3d.cpp:427-433
    if (delta > 0 && this.step?.needsFrame) {
      this.sample(clip, time, isMovingBack, { delta, restarts: false });
      this.sampled.forEach(this.holdSampled);
      this.keys.forEach(this.dropUnsampled);
      return;
    }
    clip.advanceHeld?.(this.hold, this.drop);
  }

  /** @perFrame */
  release(): void {
    this.sampled.clear();
    this.keys.forEach(this.dropUnsampled);
    this.step = null;
  }

  /** @perFrame */
  private sample(clip: PushedClip<T>, time: number, isMovingBack: boolean, step: PlaybackStep): void {
    this.step = step;
    this.sampled.clear();
    clip.sample(time, this.sampled, isMovingBack, step);
  }

  private readonly take = (value: T, key: string): void => {
    this.keys.add(key);
    this.store.set(key, value, this);
  };

  private readonly hold = (key: string, value: T): void => {
    this.keys.add(key);
    this.store.hold(key, value, this);
  };

  private readonly holdSampled = (value: T, key: string): void => this.hold(key, value);

  private readonly drop = (key: string): void => {
    if (this.keys.delete(key)) this.store.set(key, null, this);
  };

  private readonly dropUnsampled = (key: string): void => {
    if (!this.sampled.has(key)) this.drop(key);
  };
}
