import { advancePlayhead, type ClipTiming } from './playhead.js';

export interface ProcessedPlayback {
  readonly position: number;
  /** The custom speed, whose sign a ping-pong flips at either end. */
  readonly speed: number;
  /** A clip that does not loop reached its end in the direction it plays. */
  readonly isEnded: boolean;
}

// animation_player.cpp:158-227
export function processPlayback(
  { position, speed }: { position: number; speed: number },
  timing: ClipTiming,
  delta: number
): ProcessedPlayback {
  const playhead = { time: position, speed, isTurned: false };
  const isEnded = advancePlayhead(playhead, timing, delta);
  return { position: playhead.time, speed: playhead.isTurned ? -speed : speed, isEnded };
}
