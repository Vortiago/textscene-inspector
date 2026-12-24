import { AnimationLoopMode } from '../../godot/scene/animation.js';
import { fposmodp, isEqualApprox, pingpong } from '../../godot/math/math.js';
import { isAfter, isAtOrAfter, isAtOrBefore, isBackward } from './playbackTarget.js';

export interface ClipTiming {
  readonly length: number;
  readonly loopMode: number;
}

export interface Playhead {
  /** The clip time, from 0 to the length of the clip. */
  time: number;
  /** Clip seconds for each second. Negative plays the clip backwards. */
  speed: number;
  /** An end of a ping-pong clip turned the playhead, so it runs against its speed. */
  isTurned: boolean;
}

/**
 * True at the end of a clip that does not loop.
 *
 * @canonical Move the playhead of an animation clip by one step, as Godot's players do
 * @perFrame
 */
export function advancePlayhead(playhead: Playhead, timing: ClipTiming, delta: number): boolean {
  const from = playhead.time;
  const isBack = isMovingBack(playhead);
  movePlayheadTo(playhead, timing, from + delta * (playhead.isTurned ? -playhead.speed : playhead.speed));
  if (timing.loopMode === AnimationLoopMode.LINEAR || timing.loopMode === AnimationLoopMode.PINGPONG)
    return false;
  // animation_player.cpp:208-227
  const end = isBack ? 0 : timing.length;
  const isEnded =
    isEqualApprox(playhead.time, end) && (isBack ? isAtOrAfter(from, 0) : isAtOrBefore(from, end));
  if (isEnded) playhead.time = end;
  return isEnded;
}

/**
 * The end of a clip with a linear loop stays its end, where a `seek` call of Godot folds it to 0.
 *
 * @canonical Set the playhead of an animation clip to the time that a seek names
 * @perFrame
 */
export function seekPlayhead(playhead: Playhead, timing: ClipTiming, time: number): void {
  if (time >= 0 && time <= timing.length) playhead.time = time;
  else movePlayheadTo(playhead, timing, time);
}

/**
 * @canonical Whether the clip time falls as the playhead of an animation clip advances
 * @perFrame
 */
export function isMovingBack({ speed, isTurned }: Readonly<Playhead>): boolean {
  return isBackward(speed) !== isTurned;
}

/** @perFrame */
function movePlayheadTo(playhead: Playhead, { length, loopMode }: ClipTiming, time: number): void {
  switch (loopMode) {
    case AnimationLoopMode.LINEAR:
      playhead.time = fposmodp(time, length);
      return;
    case AnimationLoopMode.PINGPONG:
      if (crossesAnEnd(playhead.time, time, length)) playhead.isTurned = !playhead.isTurned;
      playhead.time = pingpong(time, length);
      return;
    default:
      playhead.time = Math.min(Math.max(time, 0), length);
  }
}

// animation_player.cpp:191-198, animation_blend_tree.cpp:173-178
/** @perFrame */
function crossesAnEnd(from: number, to: number, length: number): boolean {
  return (isAfter(0, to) && isAtOrAfter(from, 0)) || (isAfter(to, length) && isAtOrBefore(from, length));
}
