import { AnimationLoopMode } from '../../godot/scene/animation.js';
import { isAtOrAfter, isAtOrBefore, isBackward, isEqualApprox } from './playbackTarget.js';

export interface ClipTiming {
  readonly length: number;
  readonly loopMode: number;
}

export interface ProcessedPlayback {
  readonly position: number;
  /** The custom speed, whose sign a ping-pong flips at either end. */
  readonly speed: number;
  /** A clip that does not loop reached its end in the direction it plays. */
  readonly isEnded: boolean;
}

// animation_player.cpp:158-227, at the speed `speed_scale` times the custom speed.
export function processPlayback(
  { position, speed }: { position: number; speed: number },
  { length, loopMode }: ClipTiming,
  delta: number
): ProcessedPlayback {
  const backwards = isBackward(speed);
  let next = position + delta * speed;
  switch (loopMode) {
    case AnimationLoopMode.LINEAR:
      return { position: fposmod(next, length), speed, isEnded: false };
    case AnimationLoopMode.PINGPONG: {
      const isTurning = next < 0 || next > length;
      return { position: pingpong(next, length), speed: isTurning ? -speed : speed, isEnded: false };
    }
  }
  next = Math.min(Math.max(next, 0), length);
  const end = backwards ? 0 : length;
  const isEnded =
    isEqualApprox(next, end) && (backwards ? isAtOrAfter(position, 0) : isAtOrBefore(position, length));
  return { position: isEnded ? end : next, speed, isEnded };
}

/** `Math::fposmod` (math_funcs.h:279). */
function fposmod(value: number, length: number): number {
  const remainder = value % length;
  return remainder < 0 ? remainder + length : remainder;
}

/** `Math::pingpong` (math_funcs.h:667). */
function pingpong(value: number, length: number): number {
  if (length === 0) return 0;
  const cycle = (value - length) / (length * 2);
  return Math.abs((cycle - Math.floor(cycle)) * length * 2 - length);
}
