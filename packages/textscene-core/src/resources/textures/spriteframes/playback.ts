/**
 * SpriteFrames playback: a decoded animation and a playhead to the displayed
 * frame. Frame `i` shows for `durations[i] / speed` seconds (`_get_frame_duration`,
 * `scene/2d/animated_sprite_2d.cpp:542-551`). A stateless lookup: the transport
 * drivers are the only actuators.
 */

import type { SpriteFramesAnimation } from './types';

/**
 * The frame index to display at `elapsed` seconds into an animation. Loops when
 * `loop`, else holds the final frame. Degenerate animations (≤1 frame, fps ≤ 0,
 * or t ≤ 0) stay on frame 0.
 */
export function frameAtTime(animation: SpriteFramesAnimation, elapsed: number): number {
  const n = animation.frames.length;
  if (n <= 1 || animation.fps <= 0 || elapsed <= 0) return 0;

  const total = clipDuration(animation);
  if (!(total > 0)) return 0; // Also catches NaN from a malformed duration.
  const frameTimes = animation.durations.map((d) => d / animation.fps);

  // The end of a pass shows the last frame at full progress, as a play from the end starts.
  let t = elapsed;
  if (animation.loop && elapsed > total) t = elapsed % total;
  else if (elapsed >= total) return n - 1;

  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += frameTimes[i]!;
    if (t < acc) return i;
  }
  return n - 1;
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

/** Godot's `frame` and `frame_progress` at the clip time `elapsed`, within one pass of the clip. */
export function frameAndProgressAt(
  animation: SpriteFramesAnimation,
  elapsed: number
): { frame: number; progress: number } {
  const total = clipDuration(animation);
  if (!(total > 0) || elapsed <= 0) return { frame: 0, progress: 0 };
  if (elapsed >= total) return { frame: animation.frames.length - 1, progress: 1 };
  let start = 0;
  for (const [frame, duration] of animation.durations.entries()) {
    const length = duration / animation.fps;
    if (elapsed < start + length) return { frame, progress: (elapsed - start) / length };
    start += length;
  }
  return { frame: animation.frames.length - 1, progress: 1 };
}

/** The clip time of `frame` at `progress`, the inverse of `frameAndProgressAt`. */
export function timeOfFrame(animation: SpriteFramesAnimation, frame: number, progress: number): number {
  if (animation.fps <= 0) return 0;
  const before = animation.durations.slice(0, frame).reduce((sum, d) => sum + d, 0);
  return (before + progress * (animation.durations[frame] ?? 0)) / animation.fps;
}
