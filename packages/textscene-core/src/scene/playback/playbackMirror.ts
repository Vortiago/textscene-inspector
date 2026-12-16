import type { Scene } from '../openScene.js';
import type { PlaybackState } from './scenePlayback.js';

/** A player's playback as the scene that draws it holds it, for a scene that does not draw. */
export interface MirroredPlayback {
  readonly state: PlaybackState;
  /** Where the drawing scene's view drew the playback, else its playhead. */
  readonly position: number;
  readonly isTurned: boolean;
}

/** Null where no call or ready has reached the player at `livePath`. */
export type PlaybackSource = (livePath: string) => Promise<MirroredPlayback | null>;

export function mirroredPlaybackOf(scene: Scene, livePath: string): MirroredPlayback | null {
  const state = scene.playback(livePath);
  if (!state) return null;
  return {
    state,
    position: scene.playbackPosition(livePath) ?? state.playhead,
    isTurned: scene.isPlaybackTurned(livePath),
  };
}
