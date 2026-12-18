import { describe, expect, it } from 'vitest';
import { fixedFrameSeconds, fixedSteps } from './fixedSteps';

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

describe('fixedSteps', () => {
  it('steps the frame time while the seconds hold one, and keeps the rest', () => {
    const { steps, remainder } = fixedSteps(0.625, 0.25, 1);
    expect([steps, remainder]).toEqual([[0.25, 0.25], 0.125]);
  });

  it('scales each step', () => {
    expect(fixedSteps(0.5, 0.25, 2).steps).toEqual([0.5, 0.5]);
  });

  it('runs no step for less than one frame time (edge case)', () => {
    expect(fixedSteps(0.125, 0.25, 1)).toEqual({ steps: [], remainder: 0.125 });
  });
});
