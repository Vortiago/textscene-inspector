import type { Scene } from '../../scene/openScene.js';
import { mirroredPlaybackOf, type MirroredPlayback } from '../../scene/playback/playbackMirror.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** What the worker answers from: its scene, and the commands the page sent before the read. */
interface WorkerPlayback {
  scene: Scene | null;
  applied: Promise<unknown>;
}

export interface PlaybackProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    events: Record<never, never>;
    serves: { playbackOf(livePath: string): Promise<MirroredPlayback | null> };
  };
}

/** The worker's half: its view draws the playback, so it answers the page's player reads. */
export function serveWorkerPlayback(
  channel: WorkerChannel<PlaybackProtocol>,
  current: () => WorkerPlayback
): void {
  channel.serve('playbackOf', (livePath: string) => {
    const { scene, applied } = current();
    return applied.then(() => scene && mirroredPlaybackOf(scene, livePath));
  });
}

/** The page's half: `scene`'s players read the worker's playback. Returns the stop. */
export function mirrorWorkerPlayback(channel: PageChannel<PlaybackProtocol>, scene: Scene): () => void {
  return scene.mirrorPlayback((livePath) => channel.request('playbackOf', [livePath]));
}
