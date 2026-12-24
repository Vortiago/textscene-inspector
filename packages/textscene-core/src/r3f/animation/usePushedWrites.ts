import { useCallback, useEffect, useRef } from 'react';
import { flushSync, useFrame } from '@react-three/fiber';
import type { AnimationTransport } from '../contexts/AnimationTransportContext';
import type { PushStore } from '../contexts/pushStore';
import type { ClipPlayback } from './clipPlayback/clipPlayback';

export interface PlaybackStep {
  delta: number;
  restarts: boolean;
  /** A reader still approaching the sample can request another step at the same clip time. */
  needsFrame?: boolean;
}

/** What a driver samples into `out` by store key. A discrete track reads whether the time falls. */
export interface PushedClip<T> {
  name: string;
  /** Resolve a scene projection at frame time. Equivalent inputs keep the same playing clip. */
  resolve?: () => PushedClip<T>;
  /** Drain pending writes without resampling the held values or poses. */
  advanceHeld?: (publish: (key: string, value: T) => void, release?: (key: string) => void) => void;
  /** Compute fresh values or poses on every call, even at unchanged clip time. */
  sample: (time: number, out: Map<string, T>, isMovingBack: boolean, step: PlaybackStep) => void;
}

/**
 * Call it after the `useClipPlayback` that gives `playback`, because frames run in mount order.
 *
 * @canonical Push what a clip samples at its playhead to a store on each frame, until the clip stops
 */
export function usePushedWrites<T>(
  store: PushStore<T>,
  clip: PushedClip<T> | null,
  playback: Pick<ClipPlayback, 'playheadOf'>,
  /** Null while no transport drives the clip, which reads as stopped. */
  transport: Pick<AnimationTransport, 'playState' | 'isRuntime' | 'playbackSpeed' | 'seeks'> | null
): void {
  const playState = transport?.playState ?? 'stopped';
  /** Written only by the frame and `release`: what this clip writes now. */
  const written = useRef<Map<string, T>>(new Map());
  /** Written only by the frame: the next sample. It swaps with `written`, so the hook allocates no map for a frame; the sample of a clip may. */
  const sampled = useRef<Map<string, T>>(new Map());
  /** Written by the frame after resolving the clip, cleared by `release`. */
  const sampledClip = useRef<PushedClip<T> | null>(null);
  /** Written only by the frame: the counter of the calls that set the playhead, at the last sample. */
  const sampledSeeks = useRef(0);
  /** Written only by the frame and `release`: the playhead the values were sampled at. */
  const sampledAt = useRef<number | null>(null);
  /** Written only by the frame: whether that sample moved back, which a discrete track reads. */
  const sampledMovingBack = useRef(false);
  /** Written by the frame on each new sample and cleared on release. */
  const previousStep = useRef<PlaybackStep | null>(null);

  const clearKey = useCallback((_value: T, key: string) => store.set(key, null), [store]);
  const setKey = useCallback((value: T, key: string) => store.set(key, value), [store]);
  const setHeldKey = useCallback(
    (value: T, key: string) => void store.setHeld(key, value, written.current.get(key)),
    [store]
  );
  const clearUnsampled = useCallback(
    (_value: T, key: string) => {
      if (!sampled.current.has(key)) store.set(key, null);
    },
    [store]
  );

  const release = useCallback(() => {
    // The frame calls this while nothing plays, so an idle player allocates nothing.
    if (written.current.size === 0 && sampledAt.current === null) return;
    written.current.forEach(clearKey);
    written.current.clear();
    sampledAt.current = null;
    sampledClip.current = null;
    previousStep.current = null;
  }, [clearKey]);

  const publishHeld = useCallback(
    (key: string, value: T) => {
      written.current.set(key, value);
      store.set(key, value);
    },
    [store]
  );

  const releaseHeld = useCallback(
    (key: string) => {
      if (written.current.delete(key)) store.set(key, null);
    },
    [store]
  );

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
    const continuing = delta > 0 && previousStep.current?.needsFrame;
    const isHeld = !restarts && time === sampledAt.current && isMovingBack === sampledMovingBack.current;
    if (isHeld && !continuing) {
      playing.advanceHeld?.(publishHeld, releaseHeld);
      return;
    }
    sampledClip.current = playing;
    sampledSeeks.current = seeks;
    sampledAt.current = time;
    sampledMovingBack.current = isMovingBack;
    const now = sampled.current;
    now.clear();
    previousStep.current = { delta: restarts ? 0 : delta, restarts };
    playing.sample(time, now, isMovingBack, previousStep.current);
    now.forEach(isHeld ? setHeldKey : setKey);
    written.current.forEach(clearUnsampled);
    sampled.current = written.current;
    written.current = now;
  }, [
    clip,
    playState,
    timeScale,
    seeks,
    playback,
    release,
    publishHeld,
    releaseHeld,
    setKey,
    setHeldKey,
    clearUnsampled,
  ]);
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
