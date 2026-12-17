import { describe, expect, it } from 'vitest';
import { livePathOf } from '../../scene/nodePathWalk';
import type { Scene } from '../../scene/openScene';
import { draw, openPlayers } from '../../scene/playback/playbackScene.testkit';
import { channelPair } from './portChannel.testkit';
import type { PlaybackProtocol } from './playbackRelay';
import { mirrorWorkerPlayback, serveWorkerPlayback } from './playbackRelay';

describe('the playback relay', () => {
  it('answers the page’s player reads from the playback the worker draws', async () => {
    const { page, worker } = channelPair<PlaybackProtocol>();
    const drawing = openPlayers();
    await drawing.readyPlayback(livePathOf(drawing.getNode('Auto').path));
    draw(drawing, 'Auto', 0.25);
    serveWorkerPlayback(worker, () => ({ scene: drawing, applied: Promise.resolve() }));
    const pageScene = openPlayers();
    mirrorWorkerPlayback(page, pageScene);

    expect(await pageScene.getNode('Auto').call('get_current_animation_position')).toBeCloseTo(0.25);
  });

  it('answers once the commands sent before the read apply', async () => {
    const { page, worker } = channelPair<PlaybackProtocol>();
    const drawing = openPlayers();
    let apply = () => {};
    const applied = new Promise<void>((resolve) => (apply = resolve)).then(() =>
      drawing.getNode('Player').call('play', 'walk')
    );
    serveWorkerPlayback(worker, () => ({ scene: drawing, applied }));
    const pageScene: Scene = openPlayers();
    mirrorWorkerPlayback(page, pageScene);

    const isPlaying = pageScene.getNode('Player').call('is_playing');
    apply();

    expect(await isPlaying).toBe(true);
  });

  it('reads the page’s own playback again once it stops mirroring', async () => {
    const { page, worker } = channelPair<PlaybackProtocol>();
    const drawing = openPlayers();
    await drawing.getNode('Player').call('play', 'walk');
    serveWorkerPlayback(worker, () => ({ scene: drawing, applied: Promise.resolve() }));
    const pageScene = openPlayers();

    mirrorWorkerPlayback(page, pageScene)();

    expect(await pageScene.getNode('Player').call('is_playing')).toBe(false);
  });

  it('keeps mirroring while another view of the scene still mirrors', async () => {
    const first = channelPair<PlaybackProtocol>();
    const second = channelPair<PlaybackProtocol>();
    const drawing = openPlayers();
    await drawing.getNode('Player').call('play', 'walk');
    serveWorkerPlayback(first.worker, () => ({ scene: drawing, applied: Promise.resolve() }));
    serveWorkerPlayback(second.worker, () => ({ scene: drawing, applied: Promise.resolve() }));
    const pageScene = openPlayers();
    mirrorWorkerPlayback(first.page, pageScene);
    const stopSecond = mirrorWorkerPlayback(second.page, pageScene);

    stopSecond();

    expect(await pageScene.getNode('Player').call('is_playing')).toBe(true);
  });
});
