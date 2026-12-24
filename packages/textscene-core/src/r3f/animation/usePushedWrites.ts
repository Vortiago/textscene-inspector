import { useCallback, useEffect, useRef } from 'react';
import { flushSync, useFrame } from '@react-three/fiber';
import type { AnimationTransport } from '../contexts/AnimationTransportContext';
import type { ClipPlayback } from './clipPlayback/clipPlayback';
import type { PushedWriter } from './pushedWriter';

/** Whether another driver shows its value at `key`. */
export type IsCovered = (key: string) => boolean;

export interface PlaybackStep {
  delta: number;
  restarts: boolean;
  /** A reader still approaching the sample can request another step at the same clip time. */
  needsFrame?: boolean;
  /** Set by the writer for a held pose that is drawn once more. */
  isRedrawn?: boolean;
  /** Set for a held pose, which goes on with what is not covered. Only a redraw writes its tracks again. */
  isCovered?: IsCovered;
}

/** What a driver samples into `out` by store key. A discrete track reads whether the time falls. */
export interface PushedClip<T> {
  name: string;
  /** Resolve a scene projection at frame time. Equivalent inputs keep the same playing clip. */
  resolve?: () => PushedClip<T>;
  /** Drain pending writes without resampling the held values or poses. */
  advanceHeld?: (
    publish: (key: string, value: T) => void,
    release?: (key: string) => void,
    isCovered?: IsCovered
  ) => void;
  /** Drain at once all writes that the next frames would drain. */
  land?: PushedClip<T>['advanceHeld'];
  /** Whether a held sample still changes a value that is not covered. */
  isTurning?: (isCovered: IsCovered) => boolean;
  /** Whether the held value at `key` follows a covered or a redrawn one. It moves, and keeps its place. */
  isBehind?: (key: string) => boolean;
  /** Compute fresh values or poses on every call, even at unchanged clip time. */
  sample: (time: number, out: Map<string, T>, isMovingBack: boolean, step: PlaybackStep) => void;
}

/**
 * Call it after the `useClipPlayback` that gives `playback`, because frames run in mount order.
 *
 * @canonical Push what a clip samples at its playhead through a writer on each frame, until the clip stops
 */
export function usePushedWrites<T>(
  writer: PushedWriter<T>,
  clip: PushedClip<T> | null,
  playback: Pick<ClipPlayback, 'playheadOf' | 'place'>,
  /** Null while no transport drives the clip, which reads as stopped. */
  transport: Pick<AnimationTransport, 'playState' | 'isRuntime' | 'playbackSpeed' | 'seeks'> | null
): void {
  const playState = transport?.playState ?? 'stopped';
  /** Written by the frame after resolving the clip, cleared by `release`. */
  const sampledClip = useRef<PushedClip<T> | null>(null);
  /** Written only by the frame: the counter of the calls that set the playhead, at the last sample. */
  const sampledSeeks = useRef(0);
  /** Written only by the frame and `release`: the playhead the values were sampled at. */
  const sampledAt = useRef<number | null>(null);
  /** Written only by the frame: whether that sample moved back, which a discrete track reads. */
  const sampledMovingBack = useRef(false);

  const release = useCallback(() => {
    writer.release();
    sampledAt.current = null;
    sampledClip.current = null;
  }, [writer]);

  // Runtime skeletons use process time even when scripts reverse or manually advance the mixer.
  const seeks = transport?.isRuntime ? 0 : (transport?.seeks ?? 0);
  const timeScale = transport?.isRuntime
    ? 1
    : playState === 'playing'
      ? Math.abs(transport?.playbackSpeed ?? 1)
      : 0;
  /** Written only by useFrame immediately before the synchronous store write. */
  const frameDelta = useRef(0);
  const writeFrame = useCallback(() => {
    const playhead = clip && playback.playheadOf(clip.name);
    if (!playhead || playState === 'stopped') {
      release();
      return;
    }
    const playing = clip.resolve?.() ?? clip;
    // Each call that sets the playhead changes the counter. A clip that loops keeps its rotation history.
    const restarts = playing !== sampledClip.current || seeks !== sampledSeeks.current;
    const { time, isMovingBack } = playhead;
    const delta = Math.max(0, frameDelta.current) * timeScale;
    if (!restarts && time === sampledAt.current && isMovingBack === sampledMovingBack.current) {
      writer.advanceHeld(playing, time, isMovingBack, delta);
      return;
    }
    sampledClip.current = playing;
    sampledSeeks.current = seeks;
    sampledAt.current = time;
    sampledMovingBack.current = isMovingBack;
    const step = { delta: restarts ? 0 : delta, restarts };
    writer.write(playing, time, isMovingBack, step, playback.place);
    if (playback.place.isHeld) writer.advanceHeld(playing, time, isMovingBack, delta);
  }, [clip, playState, timeScale, seeks, playback, writer, release]);
  // Inside flushSync, a reader of the store renders before this frame draws.
  useFrame((_, delta) => {
    frameDelta.current = delta;
    flushSync(writeFrame);
  });

  // A stop, a deselect or a switch of clip releases at once, not on the next frame.
  useEffect(() => {
    if (!clip || playState === 'stopped') release();
  }, [clip, playState, release]);
  useEffect(() => release, [release, clip?.name]);
}
