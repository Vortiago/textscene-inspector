import { describe, expect, it } from 'vitest';
import { FrameHistory } from './frameHistory';
import type { ParticleFrame } from './particleProcess';
import type { MemberValues } from './structWords';

const UNSET_FRAME_NUMBER = 0xffffffff;

/** An encoder of the frame number alone, into its one word. */
const frameNumberWords = (frame: MemberValues, into = new Uint32Array(1)): Uint32Array => {
  into[0] = Number(frame.frame);
  return into;
};

const frameNumbered = (frame: number): ParticleFrame => ({
  emitting: true,
  system_phase: 0,
  prev_system_phase: 0,
  cycle: 0,
  explosiveness: 0,
  randomness: 0,
  time: 0,
  delta: 0,
  frame,
  amount_ratio: 0,
  random_seed: 0,
  emission_transform: [],
  emitter_velocity: [0, 0, 0],
  interp_to_end: 0,
});
const numbers = (frames: readonly Uint32Array[]) => frames.map((words) => words[0]);

describe('FrameHistory', () => {
  it('marks every frame it has not stepped yet unset (#88712)', () => {
    const history = new FrameHistory(3, frameNumberWords);

    expect(numbers(history.trailWords(3))).toEqual([
      UNSET_FRAME_NUMBER,
      UNSET_FRAME_NUMBER,
      UNSET_FRAME_NUMBER,
    ]);
  });

  it('keeps the newest frame first', () => {
    const history = new FrameHistory(3, frameNumberWords);
    [0, 1, 2, 3].forEach((frame) => history.push(frameNumbered(frame)));

    expect(numbers(history.trailWords(3))).toEqual([3, 2, 1]);
  });

  it('gives section i the frame i * depth / sections steps back (particles_storage.cpp:1166)', () => {
    const history = new FrameHistory(10, frameNumberWords);
    Array.from({ length: 10 }, (_, frame) => history.push(frameNumbered(frame)));

    expect(numbers(history.trailWords(4))).toEqual([9, 7, 4, 2]);
  });

  it('gives one section the newest frame without a trail', () => {
    const history = new FrameHistory(1, frameNumberWords);
    history.push(frameNumbered(5));

    expect(numbers(history.trailWords(1))).toEqual([5]);
  });

  it('writes each new frame over the words of the frame it drops', () => {
    const history = new FrameHistory(2, frameNumberWords);
    const kept = new Set(history.trailWords(2));
    [0, 1, 2].forEach((frame) => history.push(frameNumbered(frame)));

    expect(new Set(history.trailWords(2))).toEqual(kept);
  });
});
