import { describe, expect, it } from 'vitest';
import { stepAnimatedTexture, nextAnimatedFrame, type AnimatedTexturePlayback } from './animatedTexture';

const DEFAULT: AnimatedTexturePlayback = {
  frameCount: 3,
  startFrame: 0,
  speedScale: 1,
  oneShot: false,
  pause: false,
  durations: [0.5, 1.5, 2],
};

describe('AnimatedTexture frame_pre_draw', () => {
  it('begins at zero delta and uses a strict duration limit', () => {
    const start = stepAnimatedTexture(DEFAULT, undefined, 100);
    expect(start).toEqual({ frame: 0, time: 0 });
    const end = stepAnimatedTexture(DEFAULT, start, 0.5);
    expect(end.frame).toBe(0);
    expect(stepAnimatedTexture(DEFAULT, end, 0.125)).toEqual({ frame: 1, time: 0.125 });
  });

  it('wraps in reverse and runs at most frameCount setters per draw', () => {
    const reverse = { ...DEFAULT, speedScale: -2 };
    expect(stepAnimatedTexture(reverse, { frame: 0, time: 0 }, 0.5)).toEqual({ frame: 2, time: 0.25 });
    expect(stepAnimatedTexture(DEFAULT, { frame: 0, time: 0 }, 5)).toEqual({ frame: 0, time: 1 });
  });

  it('uses the reverse direction at zero speed and stops at the first frame for one_shot', () => {
    const playback = { ...DEFAULT, speedScale: 0, startFrame: 2, oneShot: true };
    const start = stepAnimatedTexture(playback, undefined, 1);
    expect(start.frame).toBe(2);
    expect(stepAnimatedTexture(playback, start, 0.001).frame).toBe(0);
    expect(nextAnimatedFrame(playback, { frame: 0, time: 0 })).toBe(Infinity);
  });

  it('accepts a negative duration on the first native draw', () => {
    const playback = { ...DEFAULT, durations: [-1, 2, 3] };
    expect(stepAnimatedTexture(playback, undefined, 100)).toEqual({ frame: 1, time: 1 });
  });

  it('keeps a paused frame while gathering single-precision time', () => {
    const paused = { ...DEFAULT, pause: true, startFrame: 2 };
    const start = stepAnimatedTexture(paused, undefined, 1);
    expect(stepAnimatedTexture(paused, start, 0.1)).toEqual({ frame: 2, time: Math.fround(0.1) });
    expect(nextAnimatedFrame(paused, start)).toBe(Infinity);
  });
});

it('sleeps when every step of a looping draw returns to its starting image', () => {
  const playback = { ...DEFAULT, durations: [0, -0.125, 0] };
  const state = stepAnimatedTexture(playback, null, 0);
  expect(stepAnimatedTexture(playback, state, 2).frame).toBe(state.frame);
  expect(nextAnimatedFrame(playback, state)).toBe(Infinity);
  expect(nextAnimatedFrame({ ...playback, durations: [0, Infinity, 0], speedScale: 0 }, state)).toBe(0);
});

it('loops forward, ends a reverse one-shot, and passes a zero-duration frame only after time elapses', () => {
  const forward = { ...DEFAULT, durations: [0, 0.5, 0.75] };
  const start = stepAnimatedTexture(forward, null, 12);
  expect(start.frame).toBe(0);
  expect(stepAnimatedTexture(forward, start, 0).frame).toBe(0);
  expect(stepAnimatedTexture(forward, start, 0.125).frame).toBe(1);
  expect(stepAnimatedTexture(forward, { frame: 2, time: 0 }, 0.875)).toEqual({ frame: 1, time: 0.125 });
  const reverse = { ...DEFAULT, speedScale: -1, oneShot: true };
  const end = stepAnimatedTexture(reverse, { frame: 1, time: 0 }, 3);
  expect(end.frame).toBe(0);
  expect(nextAnimatedFrame(reverse, end)).toBe(Infinity);
});
