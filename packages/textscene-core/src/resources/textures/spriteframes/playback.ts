/**
 * SpriteFrames playback: a decoded animation and a playhead to the displayed
 * frame. Frame `i` shows for `durations[i] / speed` seconds (`_get_frame_duration`,
 * `scene/2d/animated_sprite_2d.cpp:542-551`). A stateless lookup: the transport
 * drivers are the only actuators.
 */

import type { SpriteFramesAnimation } from './types';

/** The frame shown `elapsed` seconds in: a loop wraps, and a clip that does not loop holds its end. */
export function frameAtTime(
  animation: SpriteFramesAnimation,
  elapsed: number,
  isMovingBack: boolean
): number {
  const total = clipDuration(animation);
  const t = animation.loop && elapsed > total && total > 0 ? elapsed % total : elapsed;
  return frameAndProgressAt(animation, t, isMovingBack).frame;
}

/** Only a time past an end wraps, as Godot steps no frame for no time (animated_sprite_2d.cpp:198). */
export function loopedTime(time: number, duration: number, isBackward: boolean): number {
  if (time >= 0 && time <= duration) return time;
  return isBackward ? duration - positiveModulo(duration - time, duration) : positiveModulo(time, duration);
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/** One loop's total play time in seconds: the sum of per-frame display times. */
export function clipDuration(animation: SpriteFramesAnimation): number {
  if (animation.fps <= 0) return 0;
  return animation.durations.reduce((sum, d) => sum + d, 0) / animation.fps;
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
  for (const [frame, duration] of animation.durations.entries()) {
    const end = start + duration / animation.fps;
    if (elapsed < end || (isMovingBack && elapsed === end))
      return { frame, progress: (elapsed - start) / (end - start) };
    start = end;
  }
  return { frame: animation.frames.length - 1, progress: 1 };
}

/** The clip time of `frame` at `progress`, the inverse of `frameAndProgressAt`. */
export function timeOfFrame(animation: SpriteFramesAnimation, frame: number, progress: number): number {
  if (animation.fps <= 0) return 0;
  const before = animation.durations.slice(0, frame).reduce((sum, d) => sum + d, 0);
  return (before + progress * (animation.durations[frame] ?? 0)) / animation.fps;
}
