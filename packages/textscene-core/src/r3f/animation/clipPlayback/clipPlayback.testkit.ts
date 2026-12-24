import { AnimationClip, Group, NumberKeyframeTrack, Object3D } from 'three';
import type { LoopOverride, PlayState, ReportOptions } from '../../contexts/AnimationTransportContext';
import { setClipLoopMode } from '../clipLoopMode';
import type { ProgramClip } from './blendProgram';
import type { ClipRig } from './clipBinding';
import { ClipPlayback, type PlaybackFrame } from './clipPlayback';
import type { PlaybackClass } from './clipPlayhead';

export const AUTHORED_X = -7;

/** Units a second that each clip moves the body along x. */
const VELOCITIES: Record<string, number> = { slide: 10, back: -10 };

export interface StageOptions {
  speed?: number;
  program?: readonly ProgramClip[];
  /** Clip lengths in seconds. A clip of no entry lasts 1 s. */
  lengths?: Record<string, number>;
}

/** One loop mode for each clip, or one for all. */
type LoopModes = number | Record<string, number>;

/** Clips that slide one body along x, and a rig that binds those it is asked for. */
export function slidingBody(loopModes: LoopModes, lengths: StageOptions['lengths'] = {}) {
  const body = new Object3D();
  body.position.x = AUTHORED_X;
  const object = new Group().add(body);
  const clipOf = (name: string) => {
    const length = lengths[name] ?? 1;
    const track = new NumberKeyframeTrack(
      `${body.uuid}.position[x]`,
      [0, length],
      [0, VELOCITIES[name]! * length]
    );
    const clip = new AnimationClip(name, length, [track]);
    setClipLoopMode(clip, typeof loopModes === 'number' ? loopModes : loopModes[name]!);
    return clip;
  };
  const rigOf = (names: readonly string[]): ClipRig => ({
    object,
    bind: () => ({ clips: names.map(clipOf), targets: [body], isStale: () => false }),
  });
  return { body, rigOf };
}

export const alone = (clip: string, timeScale = 1): ProgramClip[] => [{ clip, weight: 1, timeScale }];

/** The program of a Blend2 of the two clips, which holds no clip of weight 0. */
export function blend(amount: number): ProgramClip[] {
  const inputs = [
    { clip: 'slide', weight: 1 - amount, timeScale: 1 },
    { clip: 'back', weight: amount, timeScale: 1 },
  ];
  return inputs.filter(({ weight }) => weight > 0);
}

/** A `ClipPlayback` over a body that clips slide, with a transport that a test sets by hand. */
export function stage(playsAs: PlaybackClass, loopModes: LoopModes, options: StageOptions = {}) {
  const { speed = 1, lengths } = options;
  const { body, rigOf } = slidingBody(loopModes, lengths);
  const allClips = Object.keys(VELOCITIES);
  const announced: ReadonlySet<string>[] = [];
  const announce = (posed: ReadonlySet<string>) => void announced.push(posed);
  const playback = new ClipPlayback(playsAs);
  let unbind = playback.bind(rigOf(allClips), announce);
  let program = options.program ?? alone('slide', speed);
  let isDriven = true;
  let isActive = true;
  const reports: { time: number; options: ReportOptions | undefined }[] = [];
  const transport = {
    playState: 'stopped' as PlayState,
    time: 0,
    seeks: 0,
    poseSeek: undefined as number | undefined,
    plays: 0,
    stopSeek: 0,
    isTurned: undefined as boolean | undefined,
    playbackSpeed: 1,
    loopOverride: 'auto' as LoopOverride,
    isRuntime: false,
    reportTime: (time: number, reported?: ReportOptions) => void reports.push({ time, options: reported }),
  };
  const drawn: number[] = [];
  const seek = (time: number) => {
    transport.time = time;
    transport.seeks++;
  };
  const frames = (count = 1, seconds = 0.1, around?: PlaybackFrame['around']) => {
    for (let i = 0; i < count; i++) {
      playback.step({ transport: isDriven ? transport : null, program, around, isActive }, seconds);
      drawn.push(body.position.x);
    }
  };
  return {
    body,
    playback,
    transport,
    announced,
    reports,
    seek,
    play() {
      transport.playState = 'playing';
      transport.plays++;
    },
    pause: () => void (transport.playState = 'paused'),
    /** A pause of a running game at `time`, after a pose that the seek `poseSeek` drew. */
    keepPose(time: number, poseSeek = transport.seeks) {
      transport.playState = 'paused';
      transport.poseSeek = poseSeek;
      seek(time);
    },
    stop() {
      transport.playState = 'stopped';
      seek(0);
      transport.stopSeek = transport.seeks;
    },
    select(clip: string) {
      program = alone(clip, speed);
      seek(0);
    },
    setProgram: (next: readonly ProgramClip[]) => void (program = next),
    override: (mode: LoopOverride) => void (transport.loopOverride = mode),
    rebind(...names: string[]) {
      unbind();
      unbind = playback.bind(rigOf(names.length ? names : allClips), announce);
    },
    unbind: () => unbind(),
    setDriven: (next: boolean) => void (isDriven = next),
    setActive: (next: boolean) => void (isActive = next),
    frames,
    /** Holds the clip at `time`, as a paused scrub does. */
    standAt(time: number) {
      transport.playState = 'paused';
      seek(time);
      frames(1, 0);
    },
    /** The x of each frame since the last call. */
    takeDrawn: () =>
      drawn
        .splice(0)
        .map((x) => Number(x.toFixed(2)) + 0)
        .join(' '),
  };
}

export type Stage = ReturnType<typeof stage>;
