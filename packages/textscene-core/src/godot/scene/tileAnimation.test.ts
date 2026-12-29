import { describe, expect, it } from 'vitest';
import { tileAnimationEnds, tileAnimationOffset, tileFrameAt } from './tileAnimation.js';

describe('tile animation slices', () => {
  const durations = [1, 2, 0.5];

  it.each([
    [0, 0],
    [1 - 1e-12, 0],
    [1, 1],
    [2, 1],
    [3 - 1e-12, 1],
    [3, 2],
    [3.2, 2],
    [3.5 - 1e-12, 2],
    [3.5, 0],
    [7, 0],
    [-0.001, 2],
  ])('selects a half-open slice at TIME %s', (time, frame) => {
    expect(tileFrameAt(tileAnimationEnds({ durations, speed: 1 }), 0, time)).toBe(frame);
  });

  it('divides the cumulative durations once so the loop lasts exactly one second', () => {
    const ends = tileAnimationEnds({ durations, speed: 3.5 });
    expect([...ends]).toEqual([Math.fround(1 / 3.5), Math.fround(3 / 3.5), 1]);
    expect(tileFrameAt(ends, 0, 1)).toBe(0);
    expect(tileFrameAt(ends, 0, ends[0]! - 1e-12)).toBe(0);
    expect(tileFrameAt(ends, 0, ends[0]!)).toBe(1);
  });

  it('uses the float32 speed before dividing each endpoint', () => {
    const ends = tileAnimationEnds({ durations, speed: 1.1 });
    expect(ends[0]).toBe(Math.fround(1 / Math.fround(1.1)));
    expect(tileFrameAt(ends, 0, 0.9090909)).toBe(1);
  });

  it('rounds each duration before adding it to the previous endpoint', () => {
    const ends = tileAnimationEnds({ durations: [1, 1.00000012, 1], speed: 1 });
    expect(tileFrameAt(ends, 0, 2)).toBe(2);
  });

  it('rounds every addition to real_t and skips a frame with coincident endpoints', () => {
    const large = 2 ** 24;
    const ends = tileAnimationEnds({ durations: [large, 1, 1, 2], speed: 1 });
    expect([...ends]).toEqual([large, large, large, large + 2]);
    expect(tileFrameAt(ends, 0, large)).toBe(3);
  });

  it('subtracts the offset before positive modulus, including at time zero', () => {
    const ends = tileAnimationEnds({ durations, speed: 1 });
    expect(tileFrameAt(ends, 0.25, 0)).toBe(2);
    expect(tileFrameAt(ends, 0.25, 0.25)).toBe(0);
    expect(tileFrameAt(ends, 0.25, 1.25)).toBe(1);
  });

  it('shows the next slice after a one millisecond first duration', () => {
    const ends = tileAnimationEnds({ durations: [0.001, 1, 1], speed: 1 });
    expect(tileFrameAt(ends, 0, 0.014)).toBe(1);
  });

  it('gives each unwritten duration in a sparse reservation one second', () => {
    const durations: number[] = [];
    durations[4] = 0.5;
    const ends = tileAnimationEnds({ durations, speed: 1 });
    expect([...ends]).toEqual([1, 2, 3, 4, 4.5]);
  });

  it.each([NaN, Infinity])('shows no slice for %s speed or duration', (value) => {
    expect(tileFrameAt(tileAnimationEnds({ durations, speed: value }), 0, 2)).toBe(-1);
    expect(tileFrameAt(tileAnimationEnds({ durations: [1, value], speed: 1 }), 0, 0)).toBe(-1);
  });
});

describe('tileAnimationOffset', () => {
  const id = 26357007791n;

  it.each([
    [32, 32, 0.114075437],
    [96, 32, 0.26542902],
    [160, 96, 0.908505321],
  ])('matches the first Godot random draw at (%i, %i)', (x, y, expected) => {
    expect(tileAnimationOffset({ x, y }, id, 1)).toBe(Math.fround(expected));
  });

  it('multiplies the random fraction by the loop length in real_t', () => {
    expect(tileAnimationOffset({ x: 32, y: 32 }, id, 3.5)).toBe(Math.fround(Math.fround(0.114075437) * 3.5));
  });

  it('separates two layers at the same position', () => {
    const position = { x: 0, y: -10 };
    expect(tileAnimationOffset(position, id, 2)).not.toBe(tileAnimationOffset(position, id + 1n, 2));
  });
});
