/**
 * Writes what a clip samples to a push store each frame, and releases it when the clip stops. The
 * AnimationPlayer's bone driver and value driver both run on it. The playhead is the one of the
 * mixer, so the pushed values and the transform tracks agree.
 */

import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { AnimationAction } from 'three';
import type { PushStore } from '../contexts/pushStore';
import { clipTimeOf, isOnReturnPass } from './actionHelpers';

/**
 * The clip a driver writes: its action name, and what it samples into `out` at a clip time, by store
 * key. `isReturnPass` says a ping-pong runs back, which a discrete track reads.
 */
export interface PushedClip<T> {
  name: string;
  advanceHeld?: (publish: (key: string, value: T) => void, release?: (key: string) => void) => void;
  sample: (time: number, out: Map<string, T>, isReturnPass: boolean) => void;
}

/**
 * Pushes `clip` to `store` while `isPlaying`. A stop, a deselect, a switch of clip or an unmount
 * releases every key written, so the authored values return.
 */
export function usePushedWrites<T>(
  store: PushStore<T>,
  clip: PushedClip<T> | null,
  isPlaying: boolean,
  actionsRef: MutableRefObject<Map<string, AnimationAction>>
): void {
  /** Written only by the frame and `release`: what this clip writes now. */
  const written = useRef<Map<string, T>>(new Map());
  /** Written only by the frame: the next sample. It swaps with `written`, so the hook allocates no map for a frame; the sample of a clip may. */
  const sampled = useRef<Map<string, T>>(new Map());
  /** Written only by the frame and `release`: the playhead the values were sampled at. */
  const sampledAt = useRef<number | null>(null);
  /** Written only by the frame: whether that sample was of a return pass, which a discrete track reads. */
  const sampledReturnPass = useRef(false);

  const release = useCallback(() => {
    // The frame calls this while nothing plays, so an idle player allocates nothing.
    if (written.current.size === 0 && sampledAt.current === null) return;
    for (const key of written.current.keys()) store.set(key, null);
    written.current.clear();
    sampledAt.current = null;
  }, [store]);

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

  useFrame(() => {
    const action = clip ? actionsRef.current.get(clip.name) : undefined;
    if (!clip || !isPlaying || !action) {
      release();
      return;
    }
    // The live playhead, which the playback loop advanced earlier this frame. A paused clip stands
    // on the values it wrote.
    const time = clipTimeOf(action);
    const isReturnPass = isOnReturnPass(action);
    if (time === sampledAt.current && isReturnPass === sampledReturnPass.current) {
      clip.advanceHeld?.(publishHeld, releaseHeld);
      return;
    }
    sampledAt.current = time;
    sampledReturnPass.current = isReturnPass;
    const now = sampled.current;
    now.clear();
    clip.sample(time, now, isReturnPass);
    for (const [key, value] of now) store.set(key, value);
    for (const key of written.current.keys()) {
      if (!now.has(key)) store.set(key, null);
    }
    sampled.current = written.current;
    written.current = now;
  });

  // A stop, a deselect or a switch of clip releases at once, not on the next frame.
  useEffect(() => {
    if (!clip || !isPlaying) release();
  }, [clip, isPlaying, release]);
  // A new clip is sampled again, though its playhead has not moved.
  useEffect(() => {
    sampledAt.current = null;
  }, [clip]);
  useEffect(() => release, [release, clip?.name]);
}
