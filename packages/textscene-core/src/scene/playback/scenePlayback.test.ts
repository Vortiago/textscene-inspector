import { describe, expect, it, vi } from 'vitest';
import { ScenePlayback, type PlaybackState } from './scenePlayback';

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

  it('counts a seek that draws no pose, and tells the views', () => {
    const { playback, held, onMoved } = heldPlayer();
    playback.keepPose(PLAYER, { ...held, playhead: 0, keptPose: 0.4 });
    const { seeks, poseSeek } = playback.of(PLAYER)!;
    expect(seeks).toBeGreaterThan(held.seeks);
    expect(poseSeek).toBe(held.seeks);
    expect(onMoved).toHaveBeenCalledExactlyOnceWith(PLAYER);
  });

  it('names no seek that drew a pose before any call made one', () => {
    const playback = new ScenePlayback(() => {});
    playback.keepPose(PLAYER, heldPlayer().held);
    const { seeks, poseSeek } = playback.of(PLAYER)!;
    expect(seeks).toBeGreaterThan(0);
    expect(poseSeek).toBe(0);
  });
});

describe('ScenePlayback mirror of a pose that a call keeps', () => {
  const mirrored = (state: PlaybackState) => ({ state, position: 0.4, isTurned: false });

  it('keeps it here too, where it stood before', () => {
    const { held } = heldPlayer();
    const page = new ScenePlayback(() => {});
    page.mirror(PLAYER, mirrored(held));
    const before = page.of(PLAYER)!;
    page.mirror(PLAYER, mirrored({ ...held, seeks: held.seeks + 1 }));
    const { seeks, poseSeek } = page.of(PLAYER)!;
    expect(seeks).toBeGreaterThan(before.seeks);
    expect(poseSeek).toBe(before.seeks);
  });

  it('draws a pose that it has not seen', () => {
    const { held } = heldPlayer();
    const page = new ScenePlayback(() => {});
    page.mirror(PLAYER, mirrored(held));
    page.mirror(PLAYER, mirrored({ ...held, seeks: held.seeks + 2, poseSeek: held.seeks + 1 }));
    const { seeks, poseSeek } = page.of(PLAYER)!;
    expect(poseSeek).toBe(seeks);
  });
});
