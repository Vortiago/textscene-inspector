import { describe, expect, it } from 'vitest';
import { fixedFrameSeconds, frameSteps } from './frameSteps';

const EMITTER = { preprocess: 0, lifetime: 1, oneShot: false, fixedFps: 0, speedScale: 1 };

describe('frameSteps', () => {
  it('steps once by the frame delta without fixed_fps', () => {
    expect(frameSteps(EMITTER, 0, 0.016)).toEqual({ steps: [0.016], remainder: 0 });
  });

  it('scales the step by speed_scale', () => {
    expect(frameSteps({ ...EMITTER, speedScale: 2 }, 0, 0.25).steps).toEqual([0.5]);
  });

  it('steps 1 / fixed_fps while the frame holds one, and keeps the rest', () => {
    const { steps, remainder } = frameSteps({ ...EMITTER, fixedFps: 10 }, 0.15, 0.1);
    expect(steps).toEqual([0.1, 0.1]);
    expect(remainder).toBeCloseTo(0.05, 12);
  });

  it('adds the remainder of the last frame to this one', () => {
    expect(frameSteps({ ...EMITTER, fixedFps: 10 }, 0.06, 0.05).steps).toEqual([0.1]);
  });

  it('caps a fixed_fps frame at 0.1 s, so a stalled frame steps no more (edge case)', () => {
    expect(frameSteps({ ...EMITTER, fixedFps: 20 }, 0, 2).steps).toEqual([0.05, 0.05]);
  });

  it('scales each fixed step by speed_scale, not the frame delta', () => {
    expect(frameSteps({ ...EMITTER, fixedFps: 10, speedScale: 0.5 }, 0, 0.1).steps).toEqual([0.05]);
  });

  it('steps by zero at speed_scale 0 (edge case)', () => {
    expect(frameSteps({ ...EMITTER, speedScale: 0 }, 0, 0.1).steps).toEqual([0]);
  });
});

describe('fixedFrameSeconds', () => {
  it('keeps a frame delta between the limits', () => {
    expect(fixedFrameSeconds(0.016)).toBe(0.016);
  });

  it('holds a stalled frame to 0.1 s', () => {
    expect(fixedFrameSeconds(2)).toBe(0.1);
  });

  it('gives a frame of no time 0.001 s (edge case)', () => {
    expect(fixedFrameSeconds(0)).toBe(0.001);
  });
});
