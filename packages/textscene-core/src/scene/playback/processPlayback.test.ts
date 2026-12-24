import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { processPlayback } from './processPlayback';

const clip = (loopMode: number) => ({ length: 1, loopMode });

describe('processPlayback', () => {
  it('moves the position by the delta at the speed', () => {
    expect(processPlayback({ position: 0.2, speed: 2 }, clip(AnimationLoopMode.NONE), 0.1)).toEqual({
      position: 0.4,
      speed: 2,
      isEnded: false,
    });
  });

  it('stops at the end of a clip that does not loop', () => {
    expect(processPlayback({ position: 0.9, speed: 1 }, clip(AnimationLoopMode.NONE), 0.5)).toMatchObject({
      position: 1,
      isEnded: true,
    });
  });

  it('stops at the start of a clip that does not loop, going backwards', () => {
    expect(processPlayback({ position: 0.1, speed: -1 }, clip(AnimationLoopMode.NONE), 0.5)).toMatchObject({
      position: 0,
      isEnded: true,
    });
  });

  it('wraps a linear loop past either end', () => {
    expect(
      processPlayback({ position: 0.9, speed: 1 }, clip(AnimationLoopMode.LINEAR), 0.25).position
    ).toBeCloseTo(0.15);
    expect(
      processPlayback({ position: 0.1, speed: -1 }, clip(AnimationLoopMode.LINEAR), 0.25).position
    ).toBeCloseTo(0.85);
  });

  it('turns a ping-pong back at its end and flips the speed', () => {
    const next = processPlayback({ position: 0.9, speed: 1 }, clip(AnimationLoopMode.PINGPONG), 0.25);
    expect(next.position).toBeCloseTo(0.85);
    expect(next.speed).toBe(-1);
  });

  // animation_player.cpp:191-198
  it('turns a ping-pong on the step after the one that lands on its end', () => {
    const speeds: number[] = [];
    let playback = { position: 0, speed: 1 };
    for (let step = 0; step < 11; step++) {
      playback = processPlayback(playback, clip(AnimationLoopMode.PINGPONG), 0.1);
      speeds.push(playback.speed);
    }
    expect(speeds).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1]);
    expect(playback.position).toBeCloseTo(0.9);
  });

  it('folds a position past the end of a ping-pong with no turn', () => {
    const next = processPlayback({ position: 1.2, speed: 1 }, clip(AnimationLoopMode.PINGPONG), 0.1);
    expect(next.position).toBeCloseTo(0.7);
    expect(next.speed).toBe(1);
  });
});
