/**
 * SpriteFrames playback lookup: playhead to displayed frame, including the
 * degenerate animations a lenient parser can produce.
 */
import { describe, it, expect } from 'vitest';
import { clipDuration, frameAndProgressAt, frameAtTime, loopedTime, timeOfFrame } from './playback';
import type { SpriteFramesAnimation } from './types';

const make = (frames: number, fps: number, loop: boolean, durations?: number[]): SpriteFramesAnimation => ({
  name: 'a',
  frames: Array.from({ length: frames }, (_, i) => `f${i}`),
  durations: durations ?? Array.from({ length: frames }, () => 1),
  fps,
  loop,
});

describe('frameAtTime', () => {
  it('starts on frame 0 at t=0', () => {
    expect(frameAtTime(make(3, 5, true), 0, false)).toBe(0);
  });

  it('advances one frame per 1/fps seconds', () => {
    const a = make(4, 5, true); // 0.2 s per frame.
    expect(frameAtTime(a, 0.1, false)).toBe(0);
    expect(frameAtTime(a, 0.25, false)).toBe(1);
    expect(frameAtTime(a, 0.45, false)).toBe(2);
  });

  it('loops back to the start after the last frame when loop=true', () => {
    const a = make(2, 5, true); // 0.4 s in total.
    expect(frameAtTime(a, 0.41, false)).toBe(0); // Wrapped.
    expect(frameAtTime(a, 0.61, false)).toBe(1);
  });

  it('holds the final frame when loop=false', () => {
    const a = make(3, 5, false); // 0.6 s in total.
    expect(frameAtTime(a, 5, false)).toBe(2);
  });

  it('honours per-frame durations', () => {
    const a = make(2, 1, true, [2, 1]); // Frame 0 shows 2 s, frame 1 shows 1 s.
    expect(frameAtTime(a, 1.5, false)).toBe(0);
    expect(frameAtTime(a, 2.5, false)).toBe(1);
  });

  it('stays on frame 0 for a single-frame or zero-fps animation', () => {
    expect(frameAtTime(make(1, 5, true), 3, false)).toBe(0);
    expect(frameAtTime(make(4, 0, true), 3, false)).toBe(0);
  });

  it('stays on frame 0 for a negative playhead', () => {
    expect(frameAtTime(make(3, 5, true), -1, false)).toBe(0);
  });

  it('returns frame 0 (not the last frame) when a duration is NaN — no stall', () => {
    const bad = make(2, 5, true, [NaN, 1]);
    // Without the NaN-aware total guard this returns n-1 and freezes there.
    expect(frameAtTime(bad, 3, false)).toBe(0);
  });
});

describe('clipDuration', () => {
  it('sums the per-frame display times', () => {
    expect(clipDuration(make(4, 5, true))).toBeCloseTo(0.8, 6);
    expect(clipDuration(make(2, 1, true, [2, 1]))).toBeCloseTo(3, 6);
  });

  it('is zero for a zero or negative fps (nothing to play)', () => {
    expect(clipDuration(make(3, 0, true))).toBe(0);
    expect(clipDuration(make(3, -5, true))).toBe(0);
  });

  it('is zero for an animation with no frames', () => {
    expect(clipDuration(make(0, 5, true))).toBe(0);
  });
});

describe('frameAtTime at the end of a pass', () => {
  it('shows the last frame of a looping clip, where a play from the end starts', () => {
    expect(frameAtTime(make(3, 5, true), 0.6, false)).toBe(2);
  });
});

describe('loopedTime', () => {
  it('wraps a forward play past the end to the start', () => {
    expect(loopedTime(1.25, 1, false)).toBeCloseTo(0.25);
  });

  it('wraps a backwards play past the start to the end', () => {
    expect(loopedTime(-0.25, 1, true)).toBeCloseTo(0.75);
  });

  it('keeps a time at either end until the playhead moves past it', () => {
    expect(loopedTime(1, 1, false)).toBe(1);
    expect(loopedTime(0, 1, true)).toBe(0);
  });
});

describe('a time on a frame boundary', () => {
  it('starts the next frame going forward', () => {
    expect(frameAndProgressAt(make(3, 5, true), 0.2, false)).toEqual({ frame: 1, progress: 0 });
    expect(frameAtTime(make(3, 5, true), 0.2, false)).toBe(1);
  });

  it('ends the frame before it going back, as a backwards set_frame leaves it', () => {
    expect(frameAndProgressAt(make(3, 5, true), 0.2, true)).toEqual({ frame: 0, progress: 1 });
    expect(frameAtTime(make(3, 5, true), 0.2, true)).toBe(0);
  });
});

describe('frameAndProgressAt', () => {
  it('gives the frame and how far into it the clip time stands', () => {
    const { frame, progress } = frameAndProgressAt(make(3, 5, false, [1, 2, 1]), 0.3, false);
    expect(frame).toBe(1);
    expect(progress).toBeCloseTo(0.25);
  });

  it('gives the last frame at full progress at the end of the clip', () => {
    expect(frameAndProgressAt(make(3, 5, false), 0.6, false)).toEqual({ frame: 2, progress: 1 });
  });

  it('gives the first frame at no progress at the start and for a still clip', () => {
    expect(frameAndProgressAt(make(3, 5, true), 0, false)).toEqual({ frame: 0, progress: 0 });
    expect(frameAndProgressAt(make(3, 0, true), 1, false)).toEqual({ frame: 0, progress: 0 });
  });
});

describe('timeOfFrame', () => {
  it('gives the clip time of a frame and its progress', () => {
    expect(timeOfFrame(make(3, 5, false, [1, 2, 1]), 1, 0.25)).toBeCloseTo(0.3);
  });

  it('gives the end of the clip for the last frame at full progress', () => {
    expect(timeOfFrame(make(3, 5, false), 2, 1)).toBeCloseTo(0.6);
  });
});
