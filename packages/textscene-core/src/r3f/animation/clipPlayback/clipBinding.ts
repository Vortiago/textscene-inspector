import { AnimationMixer, type AnimationAction, type AnimationClip, type Object3D } from 'three';
import type { AnimationDriverEntry, BoundClips } from '../../contexts/AnimationDriverContext.js';
import type { LoopOverride } from '../../contexts/AnimationTransportContext.js';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation.js';
import type { ClipTiming } from '../../../scene/playback/playhead.js';
import { clipLoopMode } from '../clipLoopMode.js';
import { declaredPoses } from '../declaredPose.js';
import { mixerOutputs, releaseStoppedMixerOutputs } from '../mixerOutputs.js';
import type { ProgramClip } from './blendProgram.js';
import type { ClipPlayhead } from './clipPlayhead.js';
import { nextWrite } from '../../writeOrder.js';
import { MovedTargets, type HoldsBack } from './movedTargets.js';

/** What a driver publishes for its clips: the object a mixer roots on, and the bind of the clips. */
export type ClipRig = Pick<AnimationDriverEntry, 'object' | 'bind'>;

/** The private call by which THREE picks the slopes at the end keys of a spline. */
interface EndsSplines {
  _setEndings(atStart: boolean, atEnd: boolean, isPingPong: boolean): void;
}

/** The private state that holds what a mixer sampled last for each property. */
interface SampledValues {
  readonly _accuIndex: number;
  readonly _nActiveBindings: number;
  readonly _bindings: readonly {
    readonly binding: { readonly node: Object3D | null; setValue(from: number[], offset: number): void };
    readonly buffer: number[];
    readonly valueSize: number;
  }[];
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
  private readonly targets: MovedTargets;
  private readonly free: BoundClips['release'];
  /** Written only by `run`: the place of the running write. */
  private writtenAt = 0;

  constructor(
    rig: ClipRig,
    private readonly announce: (posed: ReadonlySet<string>) => void
  ) {
    const { clips, targets, isStale, release } = rig.bind();
    this.isStale = isStale;
    this.free = release;
    this.mixer = new AnimationMixer(rig.object);
    for (const clip of clips) this.clips.set(clip.name, new BoundClip(clip, this.mixer));
    this.targets = new MovedTargets(targets, this.showAgain);
  }

  /**
   * Whether an object shows an authored pose that is newer than the sample.
   * @perFrame
   */
  get isOverwritten(): boolean {
    return this.targets.isOverwritten;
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
  readonly sample = (isHeldBack?: HoldsBack): void => {
    this.mixer.update(0);
    // THREE skips a value that did not change, also where something else wrote over it.
    if (this.targets.isWrittenOver) writeSample(this.mixer, isAnyObject);
    this.targets.noteSample(this.writtenAt, isHeldBack);
  };

  /**
   * Gives the place of the pose. Undefined `seconds` restart the history of a skeleton modifier.
   * @perFrame
   */
  write(move: () => void, seconds?: number): number {
    const writtenAt = nextWrite();
    this.run(move, writtenAt, seconds);
    return writtenAt;
  }

  /**
   * Draws a held pose once more below each write that came after `writtenAt`.
   * @notPerFrame only a new binding, a new `around` or an edit asks for it
   */
  redraw(move: () => void, writtenAt: number, seconds: number, isRuntime: boolean): void {
    const draw = () => this.run(move, writtenAt, seconds);
    if (isRuntime) this.targets.redrawBelowScripts(draw);
    else this.targets.redraw(draw);
  }

  /** @perFrame */
  private run(move: () => void, writtenAt: number, seconds?: number): void {
    this.writtenAt = writtenAt;
    const outputs = mixerOutputs(this.actions);
    if (outputs.declared) outputs.declared(move, writtenAt, seconds);
    else move();
    outputs.blendShapes?.();
    this.announce(outputs.uuids);
  }

  /**
   * Lets the skeletons of a held pose go on, without a new sample of the clips.
   * @perFrame
   */
  advanceHeld(seconds: number): void {
    mixerOutputs(this.actions).afterMix?.advanceHeld(seconds);
  }

  /** @perFrame */
  restore(): void {
    this.write(this.standOnAuthored);
    this.targets.showOthers();
  }

  release(): void {
    this.stopActions();
    this.targets.restore();
    this.announce(mixerOutputs(this.actions).uuids);
    this.targets.showOthers();
    this.targets.release();
    this.free?.();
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
    if (this.actions.size > 0) {
      const { uuids } = mixerOutputs(this.actions);
      this.stopActions();
      this.targets.restoreNamed(uuids);
      this.announce(uuids);
      this.targets.showOthers();
    }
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
    this.targets.restore();
  };

  private readonly showAgain = (objects: ReadonlySet<Object3D>): void => {
    if (this.actions.size === 0) return;
    // A declared pose replays the channels of each mixer itself.
    writeSample(
      this.mixer,
      (object) => objects.has(object) && !declaredPoses.has(object) && this.targets.shows(object)
    );
    const { blendShapes, uuids } = mixerOutputs(this.actions);
    blendShapes?.();
    this.announce(uuids);
  };
}

const isAnyObject = () => true;

/** @perFrame */
function writeSample(mixer: AnimationMixer, accepts: (object: Object3D) => boolean): void {
  const { _accuIndex, _bindings, _nActiveBindings } = mixer as unknown as SampledValues;
  for (let i = 0; i < _nActiveBindings; i++) {
    const { binding, buffer, valueSize } = _bindings[i]!;
    if (binding.node && accepts(binding.node)) binding.setValue(buffer, (_accuIndex + 1) * valueSize);
  }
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
