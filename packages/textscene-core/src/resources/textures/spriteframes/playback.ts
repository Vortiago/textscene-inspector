/**
 * SpriteFrames playback: a decoded animation and a playhead to the displayed
 * frame. Frame `i` shows for `durations[i] / speed` seconds (`_get_frame_duration`,
 * `scene/2d/animated_sprite_2d.cpp:542-551`). A stateless lookup: the transport
 * drivers are the only actuators.
 */

import type { SpriteFramesAnimation } from './types';
import { fposmodp } from '../../../godot/math/math';

/**
 * The frame shown `elapsed` seconds in: a loop wraps, and a clip that does not loop holds its end.
 * @perFrame
 */
export function frameAtTime(
  animation: SpriteFramesAnimation,
  elapsed: number,
  isMovingBack: boolean
): number {
  const total = clipDuration(animation);
  const t = animation.loop && elapsed > total && total > 0 ? elapsed % total : elapsed;
  return frameAndProgressAt(animation, t, isMovingBack).frame;
}

/**
 * Only a time past an end wraps, as Godot steps no frame for no time (animated_sprite_2d.cpp:198).
 * @perFrame
 */
export function loopedTime(time: number, duration: number, isBackward: boolean): number {
  if (time >= 0 && time <= duration) return time;
  return isBackward ? duration - fposmodp(duration - time, duration) : fposmodp(time, duration);
}

/**
 * One loop's total play time in seconds: the sum of per-frame display times.
 * @perFrame
 */
export function clipDuration(animation: SpriteFramesAnimation): number {
  if (animation.fps <= 0) return 0;
  return sumBefore(animation.durations, animation.durations.length) / animation.fps;
}

function sumBefore(durations: readonly number[], end: number): number {
  let sum = 0;
  for (let i = 0; i < end && i < durations.length; i++) sum += durations[i]!;
  return sum;
}

/** Godot's `frame` and `frame_progress` at `elapsed`: a boundary ends the earlier frame going back. */
export function frameAndProgressAt(
  animation: SpriteFramesAnimation,
  elapsed: number,
  isMovingBack: boolean
): { frame: number; progress: number } {
  const total = clipDuration(animation);
  if (!(total > 0) || elapsed <= 0) return { frame: 0, progress: 0 };
  if (elapsed >= total) return { frame: animation.frames.length - 1, progress: 1 };
  let start = 0;
  for (let frame = 0; frame < animation.durations.length; frame++) {
    const end = start + animation.durations[frame]! / animation.fps;
    if (elapsed < end || (isMovingBack && elapsed === end))
      return { frame, progress: (elapsed - start) / (end - start) };
    start = end;
  }
  return { frame: animation.frames.length - 1, progress: 1 };
}

/** The clip time of `frame` at `progress`, the inverse of `frameAndProgressAt`. */
export function timeOfFrame(animation: SpriteFramesAnimation, frame: number, progress: number): number {
  if (animation.fps <= 0) return 0;
  const before = sumBefore(animation.durations, frame);
  return (before + progress * (animation.durations[frame] ?? 0)) / animation.fps;
}
