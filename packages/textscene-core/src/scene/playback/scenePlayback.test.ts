import { describe, expect, it, vi } from 'vitest';
import { ScenePlayback } from './scenePlayback';

const PLAYER = 'Root/Player';

/** A player that is held at 0.4, where a view drew it. */
function heldPlayer() {
  const onMoved = vi.fn();
  const playback = new ScenePlayback(onMoved);
  playback.seek(PLAYER, {
    animation: 'walk',
    isPlaying: false,
    playhead: 0.4,
    keptPose: null,
    speed: 1,
    hasCurrent: true,
  });
  const held = playback.of(PLAYER)!;
  playback.drew(PLAYER, { seeks: held.seeks, time: 0.4 }, false);
  onMoved.mockClear();
  return { playback, held, onMoved };
}

describe('ScenePlayback keepPose', () => {
  it('stands at its playhead from then on, wherever a view drew the pose', () => {
    const { playback, held } = heldPlayer();
    playback.keepPose(PLAYER, { ...held, playhead: 0, keptPose: 0.4 });
    expect(playback.position(PLAYER)).toBe(0);
  });

  it('asks for no new seek, and tells the views', () => {
    const { playback, held, onMoved } = heldPlayer();
    playback.keepPose(PLAYER, { ...held, playhead: 0, keptPose: 0.4 });
    expect(playback.of(PLAYER)).toMatchObject({ seeks: held.seeks, keptPose: 0.4 });
    expect(onMoved).toHaveBeenCalledExactlyOnceWith(PLAYER);
  });
});
