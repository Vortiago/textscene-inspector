import type { PushStore } from '../contexts/pushStore';
import { PosePlace } from './posePlace';
import type { IsCovered, PlaybackStep, PushedClip } from './usePushedWrites';

/** @canonical Write what a clip samples to a push store, and let a held sample go on */
export class PushedWriter<T> {
  /** Written only by `take`, `hold` and `drop`: the values of this writer in the store. */
  private readonly values = new Map<string, T>();
  /** Written by `drop`, cleared by a new pose: the values that a held pose had and can get back. */
  private readonly before = new Map<string, T>();
  /** Written only by `sample` and `release`. */
  private readonly sampled = new Map<string, T>();
  /** Written only by `sample` and `release`. A reader of the sample sets its `needsFrame`. */
  private step: PlaybackStep | null = null;
  /** Written only by `write`. */
  private place = new PosePlace();
  /** Written by `write` and `advanceHeld`: the clip of the last values, also of released ones. */
  private clip: PushedClip<T> | null = null;

  /** `isNewWrite` tells a held value that moved, which goes over the values of the other drivers. */
  constructor(
    private readonly store: PushStore<T>,
    private readonly isNewWrite: (value: T, last: T | undefined) => boolean = () => false
  ) {}

  /** @perFrame */
  get isEmpty(): boolean {
    return this.values.size === 0;
  }

  /**
   * The value of this driver at `key`, also under the value of another one.
   * @perFrame
   */
  valueAt(key: string): T | undefined {
    return this.values.get(key);
  }

  /** @perFrame */
  write(
    clip: PushedClip<T>,
    time: number,
    isMovingBack: boolean,
    step: PlaybackStep,
    place: PosePlace
  ): void {
    if (place.isHeld) {
      this.clip?.land?.(this.hold, this.drop, this.isCovered);
      step.isRedrawn = true;
      step.isCovered = this.isCovered;
      step.restarts = false;
    }
    this.clip = clip;
    this.place = place;
    this.sample(clip, time, isMovingBack, step);
    this.sampled.forEach(place.isHeld ? this.redraw : this.take);
    this.values.forEach(this.dropUnsampled);
    if (!place.isHeld) this.before.clear();
  }

  /**
   * Moves what still changes over the held sample. Only a new write goes over a driver that wrote since.
   * @perFrame
   */
  advanceHeld(clip: PushedClip<T>, time: number, isMovingBack: boolean, delta: number): void {
    this.clip = clip;
    // skeleton_3d.cpp:427-433
    if (delta > 0 && this.step && (this.step.needsFrame || clip.isTurning?.(this.isCovered))) {
      this.sample(clip, time, isMovingBack, { delta, restarts: false, isCovered: this.isCovered });
      this.sampled.forEach(this.holdSampled);
      this.values.forEach(this.dropUnsampled);
      return;
    }
    clip.advanceHeld?.(this.hold, this.drop, this.isCovered);
  }

  /** @perFrame */
  release(): void {
    this.sampled.clear();
    this.values.forEach(this.dropUnsampled);
    this.step = null;
  }

  /** @perFrame */
  private sample(clip: PushedClip<T>, time: number, isMovingBack: boolean, step: PlaybackStep): void {
    this.step = step;
    this.sampled.clear();
    clip.sample(time, this.sampled, isMovingBack, step);
  }

  private readonly take = (value: T, key: string): void => {
    this.values.set(key, value);
    this.store.set(key, value, this, this.place.of(key));
  };

  /** A key without a value from before keeps the place of the pose. */
  private readonly redraw = (value: T, key: string): void => {
    const last = this.lastAt(key);
    if (last !== undefined && this.goesOver(key, value, last)) this.place.moveOn(key);
    this.take(value, key);
  };

  /** @perFrame */
  private lastAt(key: string): T | undefined {
    return this.values.get(key) ?? this.before.get(key);
  }

  /** @perFrame */
  private goesOver(key: string, value: T, last: T | undefined): boolean {
    return this.isNewWrite(value, last) && !this.clip?.isBehind?.(key);
  }

  private readonly hold = (key: string, value: T): void => {
    const isNew = this.goesOver(key, value, this.lastAt(key));
    this.values.set(key, value);
    if (isNew) this.store.set(key, value, this, this.place.moveOn(key));
    else this.store.hold(key, value, this, this.place.of(key));
  };

  /** A held pose that lost its value in the store still shows below its place. */
  private readonly isCovered: IsCovered = (key) =>
    this.store.isCovered(key, this) &&
    (this.values.has(key) || this.store.writtenAt(key) > this.place.of(key));

  private readonly holdSampled = (value: T, key: string): void => this.hold(key, value);

  private readonly drop = (key: string): void => {
    const value = this.values.get(key);
    if (value === undefined) return;
    this.before.set(key, value);
    this.values.delete(key);
    this.store.set(key, null, this);
  };

  private readonly dropUnsampled = (_value: T, key: string): void => {
    if (!this.sampled.has(key)) this.drop(key);
  };
}
