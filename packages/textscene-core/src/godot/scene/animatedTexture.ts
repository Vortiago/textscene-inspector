import { indexedKeyRegex } from '../classdb/indexedKey.js';
import { storedReal } from '../math/real.js';

export const ANIMATED_TEXTURE_COUNT_KEY = 'frames';
export const ANIMATED_TEXTURE_MAX_FRAMES = 256;
/** set_speed_scale includes the lower bound and excludes the upper (animated_texture.cpp:165–171). */
export const ANIMATED_TEXTURE_SPEED_LIMIT = 1000;
export const ANIMATED_TEXTURE_FRAME_KEY = indexedKeyRegex('^frame_(#)/(texture|duration)$', 'is_valid_int');

export interface AnimatedTexturePlayback {
  readonly frameCount: number;
  readonly startFrame: number;
  readonly pause: boolean;
  readonly oneShot: boolean;
  readonly speedScale: number;
  readonly durations: readonly number[];
}

export interface AnimatedTextureState {
  readonly frame: number;
  readonly time: number;
}

function frameLimit(playback: AnimatedTexturePlayback, frame: number): number {
  const speed = playback.speedScale === 0 ? 0 : storedReal(Math.abs(1 / playback.speedScale));
  return storedReal((playback.durations[frame] ?? 1) * speed);
}

/** One native _update_proxy call (animated_texture.cpp:36–86), including the first zero-delta draw. */
export function stepAnimatedTexture(
  playback: AnimatedTexturePlayback,
  previous: AnimatedTextureState | null | undefined,
  delta: number
): AnimatedTextureState {
  let frame = previous?.frame ?? playback.startFrame;
  let time = previous ? storedReal(previous.time + storedReal(delta)) : 0;
  for (let steps = 0; !playback.pause && steps < playback.frameCount; steps++) {
    const limit = frameLimit(playback, frame);
    if (!(time > limit)) break;
    frame += playback.speedScale > 0 ? 1 : -1;
    if (frame >= playback.frameCount) frame = playback.oneShot ? playback.frameCount - 1 : 0;
    else if (frame < 0) frame = playback.oneShot ? 0 : playback.frameCount - 1;
    time = storedReal(time - limit);
  }
  return { frame, time };
}

/** Seconds until a demand view can display a different frame. */
export function nextAnimatedFrame(playback: AnimatedTexturePlayback, state: AnimatedTextureState): number {
  if (playback.pause || (playback.frameCount === 1 && state.frame === 0)) return Infinity;
  const end = playback.speedScale > 0 ? playback.frameCount - 1 : 0;
  if (playback.oneShot && state.frame === end) return Infinity;
  const left = frameLimit(playback, state.frame) - state.time;
  if (!playback.oneShot && left <= 0 && state.frame < playback.frameCount) {
    let frame = 0;
    while (frame < playback.frameCount && frameLimit(playback, frame) <= 0) frame++;
    if (frame === playback.frameCount) return Infinity;
  }
  return Number.isNaN(left) ? Infinity : Math.max(0, left);
}
