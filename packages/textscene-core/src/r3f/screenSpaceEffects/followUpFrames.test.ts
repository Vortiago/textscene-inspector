import { describe, expect, it } from 'vitest';
import { FollowUpFrames } from './followUpFrames';

describe('FollowUpFrames', () => {
  it('asks for a second frame after the first, which reads no last frame', () => {
    expect(new FollowUpFrames().copied()).toBe(true);
  });

  it('asks for no frame after the one it asked for, which reads a settled last frame', () => {
    const frames = new FollowUpFrames();
    frames.copied();

    expect(frames.copied()).toBe(false);
  });

  it('asks again after a later frame, which may draw a changed scene its last frame lags', () => {
    const frames = new FollowUpFrames();
    frames.copied();
    frames.copied();

    expect(frames.copied()).toBe(true);
  });
});
