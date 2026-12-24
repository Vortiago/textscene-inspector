import type { AnimationClip } from 'three';
import type { AnimationTransport, ReportOptions } from '../../contexts/AnimationTransportContext.js';
import { seekPlayhead, type ClipTiming } from '../../../scene/playback/playhead.js';
import { clipIn, leadClip, type ProgramClip } from './blendProgram.js';
import { ClipBinding, standOn, type ClipRig } from './clipBinding.js';
import { playClip, seekClip, stepClip, type ClipPlayhead, type PlaybackClass } from './clipPlayhead.js';

export type PlaybackTransport = Pick<
  AnimationTransport,
  | 'playState'
  | 'time'
  | 'seeks'
  | 'plays'
  | 'stops'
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
  readonly around?: (clip: AnimationClip, move: () => void) => void;
  /** `AnimationMixer.active`: false holds the pose and each playhead, and each call but a stop waits. */
  readonly isActive?: boolean;
}

const FORWARD: ReportOptions = Object.freeze({ isTurned: false });
const TURNED: ReportOptions = Object.freeze({ isTurned: true });
const AT_PAUSE: ReportOptions = Object.freeze({ immediate: true });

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
  /** Whether an inactive time ended the play of a tree. Written only by `hold` and `startOver`. */
  private startsOver = false;
  /** Written only by `enter`. */
  private lead: ProgramClip | null = null;
  /** Written only by `readEdges`, `readStop`, `spendSeekOfStop` and `stop`. */
  private readonly edges = {
    isPlaying: false,
    isPlay: false,
    isPause: false,
    isSeek: false,
    // From 0, so a seek before the mount counts.
    seeks: 0,
    plays: 0,
    stops: 0,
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
    if (transport === null || transport.playState === 'stopped') {
      this.spendSeekOfStop(transport);
      this.stop();
      return;
    }
    this.readStop(transport);
    const { binding, edges } = this;
    // No play and no seek is read here, so each waits for the clips.
    if (binding === null) return;
    // Godot refuses a seek here. It waits, so that the pose reaches the time that the tab shows.
    if (frame.isActive === false) {
      this.hold(binding, frame.around);
      return;
    }
    this.readEdges(transport);
    this.startOver();
    const isHeld = !edges.isPlaying && !edges.isSeek;
    if (isHeld && this.playheads.size === 0) return;

    const isChanged = this.takeFrame(binding, frame.program, frame.around);
    const hasStarted = this.moveClips(binding, frame.program, transport, delta);
    if (!isHeld || isChanged || hasStarted) {
      const restartsHistory = hasStarted || (edges.isSeek && !transport.isRuntime);
      binding.write(this.poseClips, restartsHistory ? undefined : delta * historyRate(transport));
    }
    this.report(transport);
  }

  /**
   * Without this, a later pause reads the seek of the stop and draws time 0 over the authored pose.
   * @perFrame
   */
  private spendSeekOfStop(transport: PlaybackTransport | null): void {
    if (transport?.time === 0) this.edges.seeks = transport.seeks;
  }

  /**
   * A play or a pause can follow a stop before a frame sees it.
   * @perFrame
   */
  private readStop({ stops }: PlaybackTransport): void {
    if (stops === this.edges.stops) return;
    this.edges.stops = stops;
    this.stop();
  }

  /**
   * Draws the held pose where a new binding or a new `around` lost it.
   * @perFrame
   */
  private hold(binding: ClipBinding, around: PlaybackFrame['around']): void {
    // animation_tree.cpp:692-695
    this.startsOver = this.playsAs === 'AnimationTree';
    const { program } = this.drawn;
    if (program && this.takeFrame(binding, program, around)) binding.write(this.poseClips, 0);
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
  private readEdges({ playState, seeks, plays }: PlaybackTransport): void {
    const { edges } = this;
    const isPlaying = playState === 'playing';
    edges.isPlay = isPlaying && (!edges.isPlaying || plays !== edges.plays);
    edges.isPause = !isPlaying && edges.isPlaying;
    edges.isSeek = seeks !== edges.seeks;
    edges.isPlaying = isPlaying;
    edges.seeks = seeks;
    edges.plays = plays;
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
    // animation_tree.cpp:315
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
    if (!isPlaying && (!isPause || isSeek)) return;
    const playhead = this.lead && this.playheadOf(this.lead.clip);
    if (!playhead) return;
    const whilePlaying = playhead.isTurned ? TURNED : FORWARD;
    transport.reportTime(playhead.time, isPlaying ? whilePlaying : AT_PAUSE);
  }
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
