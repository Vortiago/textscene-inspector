import { describe, expect, it } from 'vitest';
import { COMMIT_FRAMES_AFTER_SETTLE } from './ResourceLoaderContext';
import { SettledFrames } from './settledFrames';

function settledAfter(frames: number, settle = new SettledFrames()): boolean {
  for (let frame = 0; frame < frames; frame++) settle.advance(false);
  return settle.hasSettled;
}

describe('the frames since a view last had work in flight', () => {
  it('has not settled while a load is in flight', () => {
    const settle = new SettledFrames();
    settle.advance(true);

    expect(settle.hasSettled).toBe(false);
  });

  it('has not settled in the frames in which the consumers of a load commit', () => {
    expect(settledAfter(COMMIT_FRAMES_AFTER_SETTLE - 1)).toBe(false);
  });

  it('has settled once the commit frames have passed', () => {
    expect(settledAfter(COMMIT_FRAMES_AFTER_SETTLE)).toBe(true);
  });

  it('counts again from a load that starts after it settled', () => {
    const settle = new SettledFrames();
    settledAfter(COMMIT_FRAMES_AFTER_SETTLE, settle);
    settle.advance(true);

    expect(settle.hasSettled).toBe(false);
  });
});
