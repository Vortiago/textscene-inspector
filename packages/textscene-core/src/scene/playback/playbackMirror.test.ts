import { describe, expect, it, vi } from 'vitest';
import { livePathOf } from '../nodePathWalk';
import type { Scene } from '../openScene';
import { mirroredPlaybackOf, type MirroredPlayback } from './playbackMirror';
import { draw, end, openPlayers } from './playbackScene.testkit';

const livePath = (scene: Scene, path: string) => livePathOf(scene.getNode(path).path);

/** A page's scene whose players read the playback `drawing` draws, as a render worker does. */
function readingFrom(drawing: Scene): Scene {
  const page = openPlayers();
  page.mirrorPlayback(async (path) => mirroredPlaybackOf(drawing, path));
  return page;
}

describe('a scene that mirrors the playback another scene draws', () => {
  it('answers a player’s reads from the autoplay the other scene readied and drew', async () => {
    const drawing = openPlayers();
    await drawing.readyPlayback(livePath(drawing, 'Auto'));
    draw(drawing, 'Auto', 0.4);
    const page = readingFrom(drawing);

    expect(await page.getNode('Auto').call('is_playing')).toBe(true);
    expect(await page.getNode('Auto').call('get_current_animation_position')).toBeCloseTo(0.4);
  });

  it('stops a player once the other scene drew the end of its clip', async () => {
    const drawing = openPlayers();
    const page = readingFrom(drawing);
    await page.getNode('Player').call('play', 'jump');
    await drawing.getNode('Player').call('play', 'jump');

    end(drawing, 'Player', 0.5);

    expect(await page.getNode('Player').call('is_playing')).toBe(false);
  });

  it('keeps its own playback when its own call moved it while the read crossed', async () => {
    const drawing = openPlayers();
    await drawing.getNode('Player').call('play', 'walk');
    await drawing.getNode('Player').call('stop');
    const page = openPlayers();
    const answers: ((mirrored: MirroredPlayback | null) => void)[] = [];
    page.mirrorPlayback(() => new Promise((resolve) => answers.push(resolve)));
    const player = page.getNode('Player');
    const play = player.call('play', 'walk');
    const isPlaying = player.call('is_playing');
    await vi.waitFor(() => expect(answers).toHaveLength(2));

    answers[0]!(mirroredPlaybackOf(drawing, livePath(drawing, 'Player')));
    await play;
    answers[1]!(mirroredPlaybackOf(drawing, livePath(drawing, 'Player')));

    expect(await isPlaying).toBe(true);
  });

  it('reads its own playback when the drawing scene cannot answer', async () => {
    const page = openPlayers();
    page.mirrorPlayback(() => Promise.reject(new Error('the drawing scene closed')));
    await page.getNode('Player').call('play', 'walk');

    expect(await page.getNode('Player').call('is_playing')).toBe(true);
  });
});
