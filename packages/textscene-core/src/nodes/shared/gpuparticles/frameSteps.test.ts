import { describe, expect, it } from 'vitest';
import type { GpuEmitter } from './emitter';
import { gpuFrameSteps } from './frameSteps';

const EMITTER = { fixedFps: 0, speedScale: 1 } as GpuEmitter;

describe('gpuFrameSteps', () => {
  it('steps once by the frame delta at speed_scale without fixed_fps', () => {
    expect(gpuFrameSteps({ ...EMITTER, speedScale: 2 }, false, 0, 0.016)).toEqual({
      steps: [0.032],
      remainder: 0,
    });
  });

  it('steps 1 / fixed_fps while the scaled frame holds one, and keeps the rest', () => {
    const { steps, remainder } = gpuFrameSteps({ ...EMITTER, fixedFps: 10 }, false, 0.15, 0.1);
    expect(steps).toEqual([0.1, 0.1]);
    expect(remainder).toBeCloseTo(0.05, 12);
  });

  it('scales the frame before it fills fixed steps, so each step stays 1 / fixed_fps', () => {
    expect(gpuFrameSteps({ ...EMITTER, fixedFps: 10, speedScale: 2 }, false, 0, 0.1).steps).toEqual([
      0.1, 0.1,
    ]);
  });

  it('caps a fixed_fps frame at 0.1 s before it scales it (edge case)', () => {
    expect(gpuFrameSteps({ ...EMITTER, fixedFps: 10 }, false, 0, 2).steps).toEqual([0.1]);
  });

  it('steps a trail at 60 Hz without fixed_fps', () => {
    expect(gpuFrameSteps(EMITTER, true, 0, 0.06).steps).toEqual([1 / 60, 1 / 60, 1 / 60]);
  });

  it('steps by zero for a negative speed_scale, as the server clamps it to 0 (edge case)', () => {
    expect(gpuFrameSteps({ ...EMITTER, speedScale: -1 }, false, 0, 0.016).steps).toEqual([0]);
  });
});
