import type { Scene } from '../../scene/openScene.js';
import { mirroredPlaybackOf, type MirroredPlayback } from '../../scene/playback/playbackMirror.js';
import type { PortChannel } from './portChannel.js';

/** What the worker answers from: its scene, and the commands the page sent before the read. */
interface WorkerPlayback {
  scene: Scene | null;
  applied: Promise<unknown>;
}

/** The worker's half: its view draws the playback, so it answers the page's player reads. */
export function serveWorkerPlayback(channel: PortChannel, current: () => WorkerPlayback): void {
  channel.serve('playbackOf', (livePath: string) => {
    const { scene, applied } = current();
    return applied.then(() => scene && mirroredPlaybackOf(scene, livePath));
  });
}

/** The page's half: `scene`'s players read the worker's playback. Returns the stop. */
export function mirrorWorkerPlayback(channel: PortChannel, scene: Scene): () => void {
  scene.mirrorPlayback((livePath) => channel.request<MirroredPlayback | null>('playbackOf', [livePath]));
  return () => scene.mirrorPlayback(null);
}
