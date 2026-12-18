import { describe, expect, it } from 'vitest';
import type { GpuEmitter } from './emitter';
import { noFrameSteps } from '../particleSteps/fixedSteps';
import { gpuFrameSteps as writeGpuFrameSteps } from './frameSteps';

const gpuFrameSteps = (emitter: GpuEmitter, isTrailed: boolean, remainder: number, delta: number) =>
  writeGpuFrameSteps(emitter, isTrailed, remainder, delta, noFrameSteps());

const EMITTER = { fixedFps: 0, speedScale: 1 } as GpuEmitter;

describe('gpuFrameSteps', () => {
  it('steps once by the frame delta at speed_scale without fixed_fps', () => {
    expect(gpuFrameSteps({ ...EMITTER, speedScale: 2 }, false, 0, 0.016)).toEqual({
      count: 1,
      seconds: 0.032,
      remainder: 0,
    });
  });

  it('steps 1 / fixed_fps while the scaled frame holds one, and keeps the rest', () => {
    const { count, seconds, remainder } = gpuFrameSteps({ ...EMITTER, fixedFps: 10 }, false, 0.15, 0.1);
    expect([count, seconds]).toEqual([2, 0.1]);
    expect(remainder).toBeCloseTo(0.05, 12);
  });

  it('scales the frame before it fills fixed steps, so each step stays 1 / fixed_fps', () => {
    expect(gpuFrameSteps({ ...EMITTER, fixedFps: 10, speedScale: 2 }, false, 0, 0.1)).toMatchObject({
      count: 2,
      seconds: 0.1,
    });
  });

  it('caps a fixed_fps frame at 0.1 s before it scales it (edge case)', () => {
    expect(gpuFrameSteps({ ...EMITTER, fixedFps: 10 }, false, 0, 2)).toMatchObject({
      count: 1,
      seconds: 0.1,
    });
  });

  it('steps a trail at 60 Hz without fixed_fps', () => {
    expect(gpuFrameSteps(EMITTER, true, 0, 0.06)).toMatchObject({ count: 3, seconds: 1 / 60 });
  });

  it('steps by zero for a negative speed_scale, as the server clamps it to 0 (edge case)', () => {
    expect(gpuFrameSteps({ ...EMITTER, speedScale: -1 }, false, 0, 0.016)).toMatchObject({
      count: 1,
      seconds: 0,
    });
  });
});
