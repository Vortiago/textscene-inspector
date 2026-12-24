/**
 * Writes what a clip samples to a push store each frame, and releases it when the clip stops. The
 * AnimationPlayer's bone driver and value driver both run on it. The playhead is the one of the
 * mixer, so the pushed values and the transform tracks agree.
 */

import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { flushSync, useFrame } from '@react-three/fiber';
import type { AnimationAction } from 'three';
import type { AnimationTransport, PlayState } from '../contexts/AnimationTransportContext';
import type { PushStore } from '../contexts/pushStore';
import { clipTimeOf, isMovingBack } from './actionHelpers';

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

export function usePushedWrites<T>(
  store: PushStore<T>,
  clip: PushedClip<T> | null,
  playState: PlayState,
  actionsRef: MutableRefObject<Map<string, AnimationAction>>,
  timing?: Pick<AnimationTransport, 'isRuntime' | 'playbackSpeed' | 'seeks'>
): void {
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
  const seeks = timing?.isRuntime ? 0 : (timing?.seeks ?? 0);
  const timeScale = timing?.isRuntime
    ? 1
    : playState === 'playing'
      ? Math.abs(timing?.playbackSpeed ?? 1)
      : 0;
  /** Written only by useFrame immediately before the synchronous store write. */
  const frameDelta = useRef(0);
  const writeFrame = useCallback(() => {
    const action = clip ? actionsRef.current.get(clip.name) : undefined;
    if (!clip || playState === 'stopped' || !action) {
      release();
      return;
    }
    // The live playhead, which the playback loop advanced earlier this frame. A paused clip stands
    // on the values it wrote.
    const playing = clip.resolve?.() ?? clip;
    // Each call that sets the playhead changes the counter. A clip that loops keeps its rotation history.
    const restarts = playing !== sampledClip.current || seeks !== sampledSeeks.current;
    const time = clipTimeOf(action);
    const movesBack = isMovingBack(action);
    const delta = Math.max(0, frameDelta.current) * timeScale;
    const continuing = delta > 0 && previousStep.current?.needsFrame;
    if (!restarts && !continuing && time === sampledAt.current && movesBack === sampledMovingBack.current) {
      playing.advanceHeld?.(publishHeld, releaseHeld);
      return;
    }
    sampledClip.current = playing;
    sampledSeeks.current = seeks;
    sampledAt.current = time;
    sampledMovingBack.current = movesBack;
    const now = sampled.current;
    now.clear();
    previousStep.current = { delta: restarts ? 0 : delta, restarts };
    playing.sample(time, now, movesBack, previousStep.current);
    now.forEach(setKey);
    written.current.forEach(clearUnsampled);
    sampled.current = written.current;
    written.current = now;
  }, [
    clip,
    playState,
    timeScale,
    seeks,
    actionsRef,
    release,
    publishHeld,
    releaseHeld,
    setKey,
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
