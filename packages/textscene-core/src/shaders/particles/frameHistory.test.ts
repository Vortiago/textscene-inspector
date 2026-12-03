import { describe, expect, it } from 'vitest';
import { FrameHistory, UNSET_FRAME } from './frameHistory';
import type { ParticleFrame } from './particleProcess';

const frameNumbered = (frame: number): ParticleFrame => ({ ...UNSET_FRAME, frame, emitting: true });
const numbers = (frames: readonly ParticleFrame[]) => frames.map((each) => each.frame);

describe('FrameHistory', () => {
  it('marks every frame it has not stepped yet unset (#88712)', () => {
    const history = new FrameHistory(3);

    expect(numbers(history.trailFrames(3))).toEqual([
      UNSET_FRAME.frame,
      UNSET_FRAME.frame,
      UNSET_FRAME.frame,
    ]);
  });

  it('keeps the newest frame first', () => {
    const history = new FrameHistory(3);
    [0, 1, 2, 3].forEach((frame) => history.push(frameNumbered(frame)));

    expect(numbers(history.trailFrames(3))).toEqual([3, 2, 1]);
  });

  it('gives section i the frame i * depth / sections steps back (particles_storage.cpp:1166)', () => {
    const history = new FrameHistory(10);
    Array.from({ length: 10 }, (_, frame) => history.push(frameNumbered(frame)));

    expect(numbers(history.trailFrames(4))).toEqual([9, 7, 4, 2]);
  });

  it('gives one section the newest frame without a trail', () => {
    const history = new FrameHistory(1);
    history.push(frameNumbered(5));

    expect(numbers(history.trailFrames(1))).toEqual([5]);
  });
});
