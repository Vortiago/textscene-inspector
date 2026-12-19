import { describe, expect, it } from 'vitest';
import { fixedFrameSeconds, fixedSteps, noFrameSteps, oneStep } from './fixedSteps';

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
    expect(fixedSteps(0.625, 0.25, 1, noFrameSteps())).toEqual({ count: 2, seconds: 0.25, remainder: 0.125 });
  });

  it('scales each step', () => {
    expect(fixedSteps(0.5, 0.25, 2, noFrameSteps())).toMatchObject({ count: 2, seconds: 0.5 });
  });

  it('runs no step for less than one frame time (edge case)', () => {
    expect(fixedSteps(0.125, 0.25, 1, noFrameSteps())).toMatchObject({ count: 0, remainder: 0.125 });
  });
});

describe('oneStep', () => {
  it('returns the target it writes', () => {
    const into = noFrameSteps();
    expect(oneStep(0.016, 0, into)).toBe(into);
  });

  it('sets the count to 1 over a count of 3', () => {
    expect(oneStep(0.5, 0, { count: 3, seconds: 9, remainder: 9 }).count).toBe(1);
  });

  it('writes a step of no time (edge case)', () => {
    expect(oneStep(0, 0, noFrameSteps())).toEqual({ count: 1, seconds: 0, remainder: 0 });
  });

  it('writes one step over the steps a target held', () => {
    const into = fixedSteps(0.5, 0.25, 1, noFrameSteps());
    expect(oneStep(0.016, 0.1, into)).toEqual({ count: 1, seconds: 0.016, remainder: 0.1 });
  });
});
