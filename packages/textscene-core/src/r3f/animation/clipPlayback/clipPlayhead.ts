import {
  advancePlayhead,
  isMovingBack,
  seekPlayhead,
  type ClipTiming,
  type Playhead,
} from '../../../scene/playback/playhead.js';
import { isAfter, isAtOrAfter } from '../../../scene/playback/playbackTarget.js';

/** The Godot class whose rules a driver plays by. An instanced GLB plays as its AnimationPlayer. */
export type PlaybackClass = 'AnimationPlayer' | 'AnimationTree';

export interface ClipPlayhead extends Playhead {
  /** Whether the clip time fell last, which a discrete track reads. */
  isMovingBack: boolean;
  /** The loop mode the clip plays with, after the loop override. */
  loopMode: number;
}

/** Where a seek puts a clip. An undefined `isTurned` keeps the pass of a ping-pong clip. */
export interface SeekTarget {
  readonly time: number;
  readonly isTurned?: boolean;
}

/** @perFrame */
export function playClip(playhead: ClipPlayhead, timing: ClipTiming, playsAs: PlaybackClass): void {
  // animation_blend_tree.cpp:145
  if (playsAs === 'AnimationTree') return;
  // animation_player.cpp:509
  playhead.isTurned = false;
  // animation_player.cpp:528-530
  if (isAtOrAfter(playhead.time, timing.length)) playhead.time = 0;
}

/** @perFrame */
export function seekClip(
  playhead: ClipPlayhead,
  timing: ClipTiming,
  { time, isTurned }: SeekTarget,
  playsAs: PlaybackClass
): void {
  const from = playhead.time;
  if (isTurned !== undefined) playhead.isTurned = isTurned;
  if (playsAs === 'AnimationTree') {
    seekPlayhead(playhead, timing, time);
    playhead.isMovingBack = isMovingBack(playhead);
    return;
  }
  // animation_player.cpp:672
  playhead.time = time;
  // animation_player.cpp:668
  playhead.isMovingBack = isTurned === undefined ? isAfter(from, time) : isMovingBack(playhead);
}

/** @perFrame */
export function stepClip(playhead: ClipPlayhead, timing: ClipTiming, delta: number): void {
  advancePlayhead(playhead, timing, delta);
  playhead.isMovingBack = isMovingBack(playhead);
}
