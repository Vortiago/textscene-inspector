import type { AnimationClip } from 'three';
import type { AnimationTransport, ReportOptions } from '../../contexts/AnimationTransportContext.js';
import { seekPlayhead, type ClipTiming } from '../../../scene/playback/playhead.js';
import { clipIn, leadClip, type ProgramClip } from './blendProgram.js';
import { ClipBinding, standOn, type ClipRig } from './clipBinding.js';
import type { HoldsBack } from './movedTargets.js';
import { playClip, seekClip, stepClip, type ClipPlayhead, type PlaybackClass } from './clipPlayhead.js';
import { enterFrame } from '../../writeOrder.js';
import { PosePlace } from '../posePlace.js';

export type PlaybackTransport = Pick<
  AnimationTransport,
  | 'playState'
  | 'time'
  | 'seeks'
  | 'poseSeek'
  | 'plays'
  | 'stopSeek'
  | 'isTurned'
  | 'playbackSpeed'
  | 'loopOverride'
  | 'isRuntime'
  | 'reportTime'
>;

export interface PlaybackFrame {
  /** Null while no transport drives the clips, which reads as stopped. */
  readonly transport: PlaybackTransport | null;
  /** Each clip once. A new array is a new blend, in which a clip of the last one keeps its playhead. */
  readonly program: readonly ProgramClip[];
  /** Runs `move` between its own work. A new function draws a held pose again. */
  readonly around?: (clip: AnimationClip, move: (isHeldBack?: HoldsBack) => void) => void;
  /** `AnimationMixer.active`: false holds the pose and each playhead, and each call but a stop waits. */
  readonly isActive?: boolean;
}

const FORWARD: ReportOptions = Object.freeze({ isTurned: false });
const TURNED: ReportOptions = Object.freeze({ isTurned: true });
const HELD_FORWARD: ReportOptions = Object.freeze({ isTurned: false, immediate: true });
const HELD_TURNED: ReportOptions = Object.freeze({ isTurned: true, immediate: true });

/** @canonical Play the clips of one driver on its transport, by the rules of the Godot class it plays as */
export class ClipPlayback {
  /** Written only by `bind` and its release. */
  private binding: ClipBinding | null = null;
  private readonly playheads = new Map<string, ClipPlayhead>();
  /** Written only by `takeFrame` and `stop`: what the last pose was drawn from. */
  private readonly drawn: {
    binding: ClipBinding | null;
    program: PlaybackFrame['program'] | null;
    around: PlaybackFrame['around'];
  } = { binding: null, program: null, around: undefined };
  /** Written only by `step` and `enterHold`. */
  private isOnHold = false;
  /** Whether an inactive time ended the play of a tree. Written only by `enterHold` and `startOver`. */
  private startsOver = false;
  /** Written only by `step`: the last frame that it entered. */
  private frame = 0;
  /** The place of the last pose, which a held one keeps. */
  readonly place = new PosePlace();
  /** Written only by `enter`. */
  private lead: ProgramClip | null = null;
  /** Written only by `readEdges`, `readStop` and `stop`. */
  private readonly edges = {
    isPlaying: false,
    isPlay: false,
    isPause: false,
    isSeek: false,
    // From 0, so a seek before the mount counts.
    seeks: 0,
    plays: 0,
    stopSeek: 0,
  };

  constructor(private readonly playsAs: PlaybackClass) {}

  /** `announce` gets the uuids of each pose. The release draws the authored one and keeps each playhead. */
  bind(rig: ClipRig, announce: (posed: ReadonlySet<string>) => void): () => void {
    const binding = new ClipBinding(rig, announce);
    this.binding = binding;
    return () => {
      binding.release();
      if (this.binding === binding) this.binding = null;
    };
  }

  isStale(): boolean {
    return this.binding?.isStale() ?? false;
  }

  /**
   * The live record. Null while stopped, and for a clip outside the program or the binding.
   * @perFrame
   */
  playheadOf(clip: string): Readonly<ClipPlayhead> | null {
    if (!this.binding?.get(clip) || !this.isInProgram(clip)) return null;
    return this.playheads.get(clip) ?? null;
  }

  /**
   * Forgets each playhead and restores the authored pose.
   * @perFrame
   */
  stop(): void {
    this.edges.isPlaying = false;
    if (this.playheads.size === 0) return;
    this.playheads.clear();
    this.drawn.program = null;
    this.binding?.restore();
  }

  /** @perFrame */
  step(frame: PlaybackFrame, delta: number): void {
    const { transport } = frame;
    this.frame = enterFrame(this.frame);
    if (transport !== null) this.readStop(transport);
    if (transport === null || transport.playState === 'stopped') {
      this.stop();
      return;
    }
    const { binding, edges } = this;
    // No play and no seek is read here, so each waits for the clips.
    if (binding === null) return;
    const seconds = delta * historyRate(transport);
    // Godot refuses a seek here. It waits, so that the pose reaches the time that the tab shows.
    if (frame.isActive === false) {
      this.enterHold(transport);
      this.hold(binding, frame.around, transport, seconds);
      return;
    }
    this.isOnHold = false;
    this.readEdges(transport);
    this.startOver();
    const isHeld = !edges.isPlaying && !edges.isSeek;
    if (isHeld && this.playheads.size === 0) return;

    const isNewPose = !isHeld || !isSameBlend(this.drawn.program, frame.program);
    const isChanged = this.takeFrame(binding, frame.program, frame.around);
    const hasStarted = this.moveClips(binding, frame.program, transport, delta);
    if (isNewPose || hasStarted) {
      const restartsHistory = hasStarted || (edges.isSeek && !transport.isRuntime);
      this.place.renew();
      binding.write(this.poseClips, this.place, restartsHistory ? undefined : seconds);
    } else {
      if (isChanged) this.redraw(binding, transport);
      this.keep(binding, seconds);
    }
    this.report(transport);
  }

  /**
   * A play or a pause can follow a stop before a frame sees it.
   * @perFrame
   */
  private readStop({ stopSeek, time }: PlaybackTransport): void {
    const { edges } = this;
    if (stopSeek === edges.stopSeek) return;
    edges.stopSeek = stopSeek;
    // Unspent, the seek of the stop draws time 0 over the authored pose at the next pause.
    if (time === 0) edges.seeks = stopSeek;
    this.stop();
  }

  /** @perFrame */
  private enterHold(transport: PlaybackTransport): void {
    if (this.isOnHold) return;
    this.isOnHold = true;
    // animation_tree.cpp:692-695
    this.startsOver = this.playsAs === 'AnimationTree';
    const { isPlaying, seeks } = this.edges;
    if (isPlaying && transport.seeks === seeks) this.reportLead(transport, HELD_FORWARD, HELD_TURNED);
  }

  /**
   * Draws the held pose again where a new binding or a new `around` lost it.
   * @perFrame
   */
  private hold(
    binding: ClipBinding,
    around: PlaybackFrame['around'],
    transport: PlaybackTransport,
    seconds: number
  ): void {
    const { program } = this.drawn;
    if (!program) return;
    if (this.takeFrame(binding, program, around)) this.redraw(binding, transport);
    this.keep(binding, seconds);
  }

  /** @perFrame */
  private redraw(binding: ClipBinding, { isRuntime }: PlaybackTransport): void {
    this.place.hold();
    if (isRuntime) binding.redrawBelowScripts(this.poseClips, this.place);
    else binding.redraw(this.poseClips, this.place);
  }

  /** @perFrame */
  private keep(binding: ClipBinding, seconds: number): void {
    this.place.hold();
    binding.advanceHeld(seconds);
  }

  /**
   * Godot pauses no tree, so a paused one holds its pose until the next play or seek.
   * @perFrame
   */
  private startOver(): void {
    const { isPlaying, isSeek } = this.edges;
    if (!this.startsOver || (!isPlaying && !isSeek)) return;
    this.startsOver = false;
    this.playheads.clear();
  }

  /** @perFrame */
  private readEdges(transport: PlaybackTransport): void {
    const { edges } = this;
    const { playState, seeks, plays } = transport;
    const isPlaying = playState === 'playing';
    edges.isPlay = isPlaying && (!edges.isPlaying || plays !== edges.plays);
    edges.isPause = !isPlaying && edges.isPlaying;
    edges.isSeek = seeks !== edges.seeks && !this.isPoseKept(transport);
    edges.isPlaying = isPlaying;
    edges.seeks = seeks;
    edges.plays = plays;
  }

  // animation_player.cpp:640-642, 790-808
  /** @perFrame */
  private isPoseKept({ poseSeek, time }: PlaybackTransport): boolean {
    if (poseSeek === undefined || this.edges.seeks < poseSeek || !this.lead) return false;
    return this.playheads.get(this.lead.clip)?.time === time;
  }

  /**
   * True when a held pose must be drawn again.
   * @perFrame
   */
  private takeFrame(
    binding: ClipBinding,
    program: PlaybackFrame['program'],
    around: PlaybackFrame['around']
  ): boolean {
    const { drawn } = this;
    const isNewBlend = drawn.binding !== binding || drawn.program !== program;
    const isChanged = isNewBlend || drawn.around !== around;
    drawn.binding = binding;
    drawn.program = program;
    drawn.around = around;
    if (isNewBlend) this.enter(program, binding);
    return isChanged;
  }

  /** @perFrame */
  private enter(program: PlaybackFrame['program'], binding: ClipBinding): void {
    this.lead = leadClip(program);
    // animation_player.cpp:520-522
    if (this.playsAs === 'AnimationPlayer') this.playheads.forEach(this.forgetOutsideProgram);
    binding.use(program);
  }

  /** @perFrame */
  private readonly forgetOutsideProgram = (_playhead: ClipPlayhead, clip: string): void => {
    if (!this.isInProgram(clip)) this.playheads.delete(clip);
  };

  /** @perFrame */
  private isInProgram(clip: string): boolean {
    const { program } = this.drawn;
    return program !== null && clipIn(program, clip) !== null;
  }

  /**
   * True when a clip came in at its start.
   * @perFrame
   */
  private moveClips(
    binding: ClipBinding,
    program: PlaybackFrame['program'],
    transport: PlaybackTransport,
    delta: number
  ): boolean {
    let hasStarted = false;
    for (let i = 0; i < program.length; i++) {
      const { clip, timeScale } = program[i]!;
      const timing = binding.get(clip)?.timings[transport.loopOverride];
      if (!timing) continue;
      let playhead = this.playheads.get(clip);
      if (!playhead) {
        playhead = playheadAtStart(timing);
        this.playheads.set(clip, playhead);
        hasStarted = true;
      }
      playhead.speed = timeScale * transport.playbackSpeed;
      this.moveClip(playhead, timing, transport, delta);
    }
    return hasStarted;
  }

  /** @perFrame */
  private moveClip(
    playhead: ClipPlayhead,
    timing: ClipTiming,
    transport: PlaybackTransport,
    delta: number
  ): void {
    const { isPlaying, isPlay, isSeek } = this.edges;
    if (playhead.loopMode !== timing.loopMode) playhead.isTurned = false;
    playhead.loopMode = timing.loopMode;
    if (isPlay) playClip(playhead, timing, this.playsAs);
    if (isSeek) seekClip(playhead, timing, transport, this.playsAs);
    // animation_blend_tree.cpp:107-113
    const landsOnSeek = isSeek && !isPlay && this.playsAs === 'AnimationTree';
    if (isPlaying && !landsOnSeek) stepClip(playhead, timing, delta);
    else if (isSeek) seekPlayhead(playhead, timing, playhead.time);
  }

  /** @perFrame */
  private readonly poseClips = (): void => {
    const binding = this.binding!;
    const { program, around } = this.drawn;
    for (let i = 0; i < program!.length; i++) {
      const bound = binding.get(program![i]!.clip);
      const playhead = this.playheads.get(program![i]!.clip);
      if (bound && playhead) standOn(bound, playhead);
    }
    const lead = this.lead && binding.get(this.lead.clip);
    if (around && lead) around(lead.clip, binding.sample);
    else binding.sample();
  };

  /** @perFrame */
  private report(transport: PlaybackTransport): void {
    const { isPlaying, isPause, isSeek } = this.edges;
    if (isPlaying) this.reportLead(transport, FORWARD, TURNED);
    else if (isPause && !isSeek) this.reportLead(transport, HELD_FORWARD, HELD_TURNED);
  }

  /** @perFrame */
  private reportLead(transport: PlaybackTransport, forward: ReportOptions, turned: ReportOptions): void {
    const playhead = this.lead && this.playheadOf(this.lead.clip);
    if (playhead) transport.reportTime(playhead.time, playhead.isTurned ? turned : forward);
  }
}

/**
 * The speed of a clip is no part of its pose.
 * @perFrame
 */
function isSameBlend(last: PlaybackFrame['program'] | null, next: PlaybackFrame['program']): boolean {
  if (last === next) return true;
  if (last === null || last.length !== next.length) return false;
  for (let i = 0; i < next.length; i++)
    if (last[i]!.clip !== next[i]!.clip || last[i]!.weight !== next[i]!.weight) return false;
  return true;
}

function playheadAtStart({ loopMode }: ClipTiming): ClipPlayhead {
  return { time: 0, speed: 1, isTurned: false, isMovingBack: false, loopMode };
}

/**
 * The seconds that a skeleton modifier sees for each second of the frame.
 * @perFrame
 */
function historyRate({ isRuntime, playState, playbackSpeed }: PlaybackTransport): number {
  if (isRuntime) return 1;
  return playState === 'playing' ? Math.abs(playbackSpeed) : 0;
}
