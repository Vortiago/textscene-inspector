import type { PushStore } from '../contexts/pushStore';
import { PosePlace } from './posePlace';
import type { IsCovered, PlaybackStep, PushedClip } from './usePushedWrites';

/** @canonical Write what a clip samples to a push store, and let a held sample go on */
export class PushedWriter<T> {
  /** Written only by `take`, `hold` and `drop`: the values of this writer in the store. */
  private readonly values = new Map<string, T>();
  /** Written only by `write`: the values that the last redraws did not reach, until a new pose. */
  private readonly missing = new Map<string, T>();
  /** Written only by `sample` and `release`. */
  private readonly sampled = new Map<string, T>();
  /** Written only by `sample` and `release`. A reader of the sample sets its `needsFrame`. */
  private step: PlaybackStep | null = null;
  /** Written only by `write`. */
  private place = new PosePlace();
  /** Written only by `advanceHeld`. */
  private held: PushedClip<T> | null = null;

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
    this.place = place;
    if (place.isHeld) {
      step.isRedrawn = true;
      step.restarts = false;
    } else this.missing.clear();
    this.sample(clip, time, isMovingBack, step);
    if (place.isHeld) this.values.forEach(this.missUnsampled);
    this.sampled.forEach(this.take);
    this.values.forEach(this.dropUnsampled);
  }

  /**
   * Moves what still changes over the held sample. Only a new write goes over a driver that wrote since.
   * @perFrame
   */
  advanceHeld(clip: PushedClip<T>, time: number, isMovingBack: boolean, delta: number): void {
    this.held = clip;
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

  private readonly hold = (key: string, value: T): void => {
    const last = this.values.get(key) ?? this.missing.get(key);
    const isNew = this.isNewWrite(value, last) && !this.held?.isBehind?.(key);
    this.values.set(key, value);
    if (isNew) this.store.set(key, value, this, this.place.moveOn(key));
    else this.store.hold(key, value, this, this.place.of(key));
  };

  private readonly isCovered: IsCovered = (key) => this.store.isCovered(key, this);

  private readonly holdSampled = (value: T, key: string): void => this.hold(key, value);

  private readonly drop = (key: string): void => {
    if (this.values.delete(key)) this.store.set(key, null, this);
  };

  private readonly missUnsampled = (value: T, key: string): void => {
    if (!this.sampled.has(key)) this.missing.set(key, value);
  };

  private readonly dropUnsampled = (_value: T, key: string): void => {
    if (!this.sampled.has(key)) this.drop(key);
  };
}
