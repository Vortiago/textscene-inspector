import { AnimationMixer, type AnimationAction, type AnimationClip } from 'three';
import type { AnimationDriverEntry, BoundClips } from '../../contexts/AnimationDriverContext.js';
import type { LoopOverride } from '../../contexts/AnimationTransportContext.js';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation.js';
import type { ClipTiming } from '../../../scene/playback/playhead.js';
import { clipLoopMode } from '../clipLoopMode.js';
import { mixerOutputs, releaseStoppedMixerOutputs } from '../mixerOutputs.js';
import { restoreSnapshot, snapshotPose, type PoseSnapshot } from '../poseSnapshot.js';
import type { ClipPlayhead } from './clipPlayhead.js';

/** What a driver publishes for its clips: the object a mixer roots on, and the bind of the clips. */
export type ClipRig = Pick<AnimationDriverEntry, 'object' | 'bind'>;

/** The private call by which THREE picks the slopes at the end keys of a spline. */
interface EndsSplines {
  _setEndings(atStart: boolean, atEnd: boolean, isPingPong: boolean): void;
}

interface BoundClip {
  readonly clip: AnimationClip;
  readonly action: AnimationAction;
  readonly timings: Readonly<Record<LoopOverride, ClipTiming>>;
  /** Written only by `standOn`: the loop mode that the slopes at the end keys are for. */
  endsFor: number | null;
}

/** One bind of a driver's clips to a THREE mixer that samples them and never advances. */
export class ClipBinding {
  readonly isStale: BoundClips['isStale'];
  private readonly mixer: AnimationMixer;
  /** One map for its life, because `mixerOutputs` caches by the identity of the map. */
  private readonly actions = new Map<string, AnimationAction>();
  private readonly clips = new Map<string, BoundClip>();
  private readonly authored: readonly PoseSnapshot[];

  constructor(
    rig: ClipRig,
    private readonly announce: (posed: ReadonlySet<string>) => void
  ) {
    const { clips, targets, isStale } = rig.bind();
    this.isStale = isStale;
    this.mixer = new AnimationMixer(rig.object);
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name, action);
      this.clips.set(clip.name, { clip, action, timings: timingsOf(clip), endsFor: null });
    }
    this.authored = snapshotPose(targets);
  }

  /** @perFrame */
  get(clip: string): BoundClip | undefined {
    return this.clips.get(clip);
  }

  /** @perFrame */
  readonly sample = (): void => {
    this.mixer.update(0);
  };

  /**
   * Undefined `seconds` restart the history of a skeleton modifier.
   * @perFrame
   */
  write(move: () => void, seconds?: number): void {
    const outputs = mixerOutputs(this.actions);
    if (outputs.declared) outputs.declared(move, seconds);
    else move();
    outputs.blendShapes?.();
    this.announce(outputs.uuids);
  }

  /** @perFrame */
  restore(): void {
    this.write(this.standOnAuthored);
  }

  release(): void {
    this.mixer.stopAllAction();
    releaseStoppedMixerOutputs(this.actions);
    restoreSnapshot(this.authored);
    this.announce(mixerOutputs(this.actions).uuids);
  }

  /** @perFrame */
  stopClip(clip: string): void {
    const action = this.actions.get(clip);
    if (!action?.isScheduled()) return;
    action.stop();
    releaseStoppedMixerOutputs(this.actions);
  }

  private readonly standOnAuthored = (): void => {
    this.mixer.stopAllAction();
    restoreSnapshot(this.authored);
  };
}

/** @perFrame */
export function standOn(bound: BoundClip, { time, loopMode }: Readonly<ClipPlayhead>): void {
  const { action } = bound;
  if (bound.endsFor !== loopMode) {
    bound.endsFor = loopMode;
    const isPingPong = loopMode === AnimationLoopMode.PINGPONG;
    const isOnce = !isPingPong && loopMode !== AnimationLoopMode.LINEAR;
    (action as unknown as EndsSplines)._setEndings(isOnce, isOnce, isPingPong);
  }
  action.time = time;
  if (!action.isScheduled()) action.play();
}

function timingsOf(clip: AnimationClip): BoundClip['timings'] {
  const length = Math.max(clip.duration, ANIM_MIN_LENGTH);
  return {
    auto: { length, loopMode: clipLoopMode(clip) },
    loop: { length, loopMode: AnimationLoopMode.LINEAR },
    once: { length, loopMode: AnimationLoopMode.NONE },
  };
}
