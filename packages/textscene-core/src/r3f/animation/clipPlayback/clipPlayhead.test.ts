import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import { playClip, seekClip, stepClip, type ClipPlayhead } from './clipPlayhead';

const PING_PONG = { length: 1, loopMode: AnimationLoopMode.PINGPONG };
const ONCE = { length: 1, loopMode: AnimationLoopMode.NONE };

function playheadAt(time: number, isTurned = false): ClipPlayhead {
  return { time, speed: 1, isTurned, isMovingBack: isTurned, loopMode: AnimationLoopMode.PINGPONG };
}

describe('playClip', () => {
  it('starts a player on a forward pass from where it stands', () => {
    const playhead = playheadAt(0.6, true);
    playClip(playhead, PING_PONG, 'AnimationPlayer');
    expect(playhead).toMatchObject({ time: 0.6, isTurned: false });
  });

  it('starts a player at the end of its clip again', () => {
    const playhead = playheadAt(1);
    playClip(playhead, ONCE, 'AnimationPlayer');
    expect(playhead.time).toBe(0);
  });

  it('leaves a tree on the pass and the time where it stands', () => {
    const playhead = playheadAt(1, true);
    playClip(playhead, PING_PONG, 'AnimationTree');
    expect(playhead).toEqual(playheadAt(1, true));
  });
});

describe('seekClip', () => {
  it.each(['AnimationPlayer', 'AnimationTree'] as const)(
    'keeps the pass of a ping-pong clip: %s',
    (playsAs) => {
      const playhead = playheadAt(0.54, true);
      seekClip(playhead, PING_PONG, { time: 0.4 }, playsAs);
      expect(playhead).toMatchObject({ time: 0.4, isTurned: true });
    }
  );

  it.each(['AnimationPlayer', 'AnimationTree'] as const)(
    'takes the pass that the seek names: %s',
    (playsAs) => {
      const playhead = playheadAt(0.54, true);
      seekClip(playhead, PING_PONG, { time: 0.4, isTurned: false }, playsAs);
      expect(playhead).toMatchObject({ time: 0.4, isTurned: false, isMovingBack: false });
    }
  );

  it('turns a tree past the end, and leaves the time of a player for its next step', () => {
    const [tree, player] = [playheadAt(0.2), playheadAt(0.2)];
    seekClip(tree, PING_PONG, { time: 1.4 }, 'AnimationTree');
    seekClip(player, PING_PONG, { time: 1.4 }, 'AnimationPlayer');
    expect(tree).toMatchObject({ time: expect.closeTo(0.6), isTurned: true });
    expect(player).toMatchObject({ time: 1.4, isTurned: false });
  });

  it.each([
    ['back', 0.64, 0.3, true],
    ['on', 0.3, 0.64, false],
    ['to the time where it stands, one float step off', 0.1 + 0.1 + 0.1, 0.3, false],
  ])('reads a seek of a player %s', (_where, from, time, isBack) => {
    const playhead = playheadAt(from);
    seekClip(playhead, ONCE, { time }, 'AnimationPlayer');
    expect(playhead.isMovingBack).toBe(isBack);
  });

  it('reads the pass of a tree, whichever way its seek moves', () => {
    const playhead = playheadAt(0.64);
    seekClip(playhead, PING_PONG, { time: 0.3 }, 'AnimationTree');
    expect(playhead.isMovingBack).toBe(false);
  });
});

describe('stepClip', () => {
  it('moves the playhead by its speed', () => {
    const playhead = { ...playheadAt(0.2), speed: 2 };
    stepClip(playhead, PING_PONG, 0.1);
    expect(playhead).toMatchObject({ time: expect.closeTo(0.4), isMovingBack: false });
  });

  it('moves back once an end turned the clip', () => {
    const playhead = playheadAt(0.95);
    stepClip(playhead, PING_PONG, 0.1);
    expect(playhead).toMatchObject({ time: expect.closeTo(0.95), isTurned: true, isMovingBack: true });
  });

  it('moves back at a negative speed', () => {
    const playhead = { ...playheadAt(0.5), speed: -1 };
    stepClip(playhead, ONCE, 0.1);
    expect(playhead).toMatchObject({ time: expect.closeTo(0.4), isTurned: false, isMovingBack: true });
  });
});
