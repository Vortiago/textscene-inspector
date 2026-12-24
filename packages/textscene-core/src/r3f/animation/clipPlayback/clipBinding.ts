import { AnimationMixer, type AnimationAction, type AnimationClip } from 'three';
import type { AnimationDriverEntry, BoundClips } from '../../contexts/AnimationDriverContext.js';
import type { LoopOverride } from '../../contexts/AnimationTransportContext.js';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation.js';
import type { ClipTiming } from '../../../scene/playback/playhead.js';
import { clipLoopMode } from '../clipLoopMode.js';
import { mixerOutputs, releaseStoppedMixerOutputs } from '../mixerOutputs.js';
import { restoreSnapshot, snapshotPose, type PoseSnapshot } from '../poseSnapshot.js';
import type { ProgramClip } from './blendProgram.js';
import type { ClipPlayhead } from './clipPlayhead.js';

/** What a driver publishes for its clips: the object a mixer roots on, and the bind of the clips. */
export type ClipRig = Pick<AnimationDriverEntry, 'object' | 'bind'>;

/** The private call by which THREE picks the slopes at the end keys of a spline. */
interface EndsSplines {
  _setEndings(atStart: boolean, atEnd: boolean, isPingPong: boolean): void;
}

class BoundClip {
  readonly timings: Readonly<Record<LoopOverride, ClipTiming>>;
  /** Written only by `standOn`: the loop mode that the slopes at the end keys are for. */
  endsFor: number | null = null;

  constructor(
    readonly clip: AnimationClip,
    private readonly mixer: AnimationMixer
  ) {
    this.timings = timingsOf(clip);
  }

  /**
   * Made on the first ask, because THREE then binds every track of the clip.
   * @perFrame
   */
  get action(): AnimationAction {
    return this.mixer.clipAction(this.clip);
  }
}

/** One bind of a driver's clips to a THREE mixer that samples them and never advances. */
export class ClipBinding {
  readonly isStale: BoundClips['isStale'];
  private readonly mixer: AnimationMixer;
  /** Written only by `take`, as a new map, because `mixerOutputs` caches by the identity of the map. */
  private actions: ReadonlyMap<string, AnimationAction> = new Map();
  private readonly clips = new Map<string, BoundClip>();
  private readonly authored: readonly PoseSnapshot[];

  constructor(
    rig: ClipRig,
    private readonly announce: (posed: ReadonlySet<string>) => void
  ) {
    const { clips, targets, isStale } = rig.bind();
    this.isStale = isStale;
    this.mixer = new AnimationMixer(rig.object);
    for (const clip of clips) this.clips.set(clip.name, new BoundClip(clip, this.mixer));
    this.authored = snapshotPose(targets);
  }

  /** @perFrame */
  get(clip: string): BoundClip | undefined {
    return this.clips.get(clip);
  }

  /**
   * Holds the actions of the program alone, because each write reads every action it holds.
   * @perFrame
   */
  use(program: readonly ProgramClip[]): void {
    if (!this.holds(program)) this.take(program);
    for (let i = 0; i < program.length; i++)
      this.actions.get(program[i]!.clip)?.setEffectiveWeight(program[i]!.weight);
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

  /**
   * Lets the skeletons that read a held pose go on, and writes the pose again only for a modifier that turns.
   * @perFrame
   */
  advanceHeld(move: () => void, seconds: number): void {
    const { afterMix } = mixerOutputs(this.actions);
    // skeleton_3d.cpp:427-433
    if (seconds > 0 && afterMix?.needsFrame()) this.write(move, seconds);
    else afterMix?.advanceHeld();
  }

  /** @perFrame */
  restore(): void {
    this.write(this.standOnAuthored);
  }

  release(): void {
    this.stopActions();
    restoreSnapshot(this.authored);
    this.announce(mixerOutputs(this.actions).uuids);
  }

  /** @perFrame */
  private holds(program: readonly ProgramClip[]): boolean {
    let boundCount = 0;
    for (let i = 0; i < program.length; i++) {
      if (!this.clips.has(program[i]!.clip)) continue;
      if (!this.actions.has(program[i]!.clip)) return false;
      boundCount++;
    }
    return boundCount === this.actions.size;
  }

  private take(program: readonly ProgramClip[]): void {
    this.stopActions();
    if (this.actions.size > 0) this.announce(mixerOutputs(this.actions).uuids);
    this.actions = new Map(
      program.flatMap(({ clip }) => {
        const bound = this.clips.get(clip);
        return bound ? [[clip, bound.action] as const] : [];
      })
    );
  }

  private stopActions(): void {
    this.mixer.stopAllAction();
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
