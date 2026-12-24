import type { PushStore } from '../contexts/pushStore';
import type { PlaybackStep, PushedClip } from './usePushedWrites';

/** @canonical Write what a clip samples to a push store, and let a held sample go on */
export class PushedWriter<T> {
  /** Written only by `take`, `publish` and `drop`: the last write of each key. */
  private readonly written = new Map<string, T>();
  /** Written only by `take`, `publish` and `drop`: the held value of each key that another driver has. */
  private readonly refused = new Map<string, T>();
  /** Written only by `sample` and `release`. */
  private readonly sampled = new Map<string, T>();
  /** Written only by `sample` and `release`. A reader of the sample sets its `needsFrame`. */
  private step: PlaybackStep | null = null;

  constructor(private readonly store: PushStore<T>) {}

  /** @perFrame */
  get isEmpty(): boolean {
    return this.written.size === 0;
  }

  /** @perFrame */
  write(clip: PushedClip<T>, time: number, isMovingBack: boolean, step: PlaybackStep): void {
    this.sample(clip, time, isMovingBack, step);
    this.sampled.forEach(this.take);
    this.dropMissing();
  }

  /**
   * Moves what still changes over the held sample. A key that another driver wrote since keeps its value.
   * @perFrame
   */
  advanceHeld(clip: PushedClip<T>, time: number, isMovingBack: boolean, delta: number): void {
    // skeleton_3d.cpp:427-433
    if (delta > 0 && this.step?.needsFrame) {
      this.sample(clip, time, isMovingBack, { delta, restarts: false });
      this.sampled.forEach(this.publishSampled);
      this.dropMissing();
      return;
    }
    this.refused.forEach(this.publishSampled);
    clip.advanceHeld?.(this.publish, this.drop);
  }

  /** @perFrame */
  release(): void {
    this.sampled.clear();
    this.dropMissing();
    this.step = null;
  }

  /** @perFrame */
  private sample(clip: PushedClip<T>, time: number, isMovingBack: boolean, step: PlaybackStep): void {
    this.step = step;
    this.sampled.clear();
    clip.sample(time, this.sampled, isMovingBack, step);
  }

  /** @perFrame */
  private dropMissing(): void {
    this.written.forEach(this.dropUnsampled);
    this.refused.forEach(this.dropUnsampled);
  }

  private readonly take = (value: T, key: string): void => {
    this.refused.delete(key);
    this.store.set(key, value);
    this.written.set(key, value);
  };

  private readonly publish = (key: string, value: T): void => {
    if (this.store.setHeld(key, value, this.written.get(key))) {
      this.refused.delete(key);
      this.written.set(key, value);
    } else this.refused.set(key, value);
  };

  private readonly publishSampled = (value: T, key: string): void => this.publish(key, value);

  private readonly drop = (key: string): void => {
    this.refused.delete(key);
    const last = this.written.get(key);
    if (this.written.delete(key)) this.store.setHeld(key, null, last);
  };

  private readonly dropUnsampled = (_value: T, key: string): void => {
    if (!this.sampled.has(key)) this.drop(key);
  };
}
