import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { advancePlayhead, isMovingBack, seekPlayhead, type ClipTiming, type Playhead } from './playhead';

const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;
const OUTSIDE_THE_ENUM = 7;

const playheadAt = (time: number, speed = 1, isTurned = false): Playhead => ({ time, speed, isTurned });
const clipOf = (loopMode: number, length = 1): ClipTiming => ({ length, loopMode });

/** Godot stores a length as a float32. */
const MEASURED_SECONDS = Math.fround(0.72);

/** A clip time, then "b" for a playhead that moves back. */
function shown(playhead: Playhead): string {
  return `${Number(playhead.time.toFixed(2)) + 0}${isMovingBack(playhead) ? 'b' : ''}`;
}

function walk(playhead: Playhead, timing: ClipTiming, deltas: readonly number[]): string {
  return deltas
    .map((delta) => {
      advancePlayhead(playhead, timing, delta);
      return shown(playhead);
    })
    .join(' ');
}

const steps = (count: number, seconds = 0.1) => Array.from({ length: count }, () => seconds);

describe('advancePlayhead, against the clip times of Godot 4.6.3', () => {
  it.each([
    ['no loop', NONE, '0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.72 0.72'],
    ['a linear loop', LINEAR, '0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.08 0.18'],
    [
      'a ping-pong loop',
      PINGPONG,
      '0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.64b 0.54b 0.44b 0.34b 0.24b 0.14b 0.04b 0.06',
    ],
  ])('plays %s', (_what, loopMode, times) => {
    const count = times.split(' ').length;
    expect(walk(playheadAt(0), clipOf(loopMode, MEASURED_SECONDS), steps(count))).toBe(times);
  });

  it.each([
    ['a linear loop', LINEAR, '0.25 0.5 0.75 0 0.25'],
    [
      'a ping-pong loop, which turns on the step after its end',
      PINGPONG,
      '0.25 0.5 0.75 1 0.75b 0.5b 0.25b 0b 0.25',
    ],
  ])('lands on the end of %s', (_what, loopMode, times) => {
    const count = times.split(' ').length;
    expect(walk(playheadAt(0), clipOf(loopMode), steps(count, 0.25))).toBe(times);
  });

  it.each([
    ['no loop', NONE, '0.1 0.72 0.72 0.72'],
    ['a loop mode outside the enum', OUTSIDE_THE_ENUM, '0.1 0.72 0.72 0.72'],
    ['a linear loop', LINEAR, '0.1 0.16 0.26 0.36'],
    ['a ping-pong loop', PINGPONG, '0.1 0.16b 0.06b 0.04'],
  ])('takes a step longer than the clip: %s', (_what, loopMode, times) => {
    expect(walk(playheadAt(0), clipOf(loopMode, MEASURED_SECONDS), [0.1, 1.5, 0.1, 0.1])).toBe(times);
  });

  it('turns a ping-pong clip once in a step that crosses both ends', () => {
    expect(walk(playheadAt(0), clipOf(PINGPONG), [0.1, 2.3, 0.1])).toBe('0.1 0.4b 0.3b');
  });

  it.each([
    ['no loop', NONE, '0b 0b'],
    ['a linear loop', LINEAR, '0.62b 0.52b'],
    ['a ping-pong loop', PINGPONG, '0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.64b 0.54b'],
  ])('plays backwards from the start: %s', (_what, loopMode, times) => {
    const count = times.split(' ').length;
    expect(walk(playheadAt(0, -1), clipOf(loopMode, MEASURED_SECONDS), steps(count))).toBe(times);
  });
});

describe('the answer of advancePlayhead', () => {
  it.each([
    ['at the end', playheadAt(0.95), true],
    ['at the start of a clip that plays backwards', playheadAt(0.05, -1), true],
    ['between the ends', playheadAt(0.5), false],
  ])('says whether a clip that does not loop ended: %s', (_where, playhead, isEnded) => {
    expect(advancePlayhead(playhead, clipOf(NONE), 0.1)).toBe(isEnded);
  });

  it.each([
    ['a linear loop', LINEAR, playheadAt(0.1, -1)],
    ['a ping-pong loop', PINGPONG, playheadAt(0.9)],
  ])('is false on an end of %s, which goes on', (_what, loopMode, playhead) => {
    expect(advancePlayhead(playhead, clipOf(loopMode), 0.1)).toBe(false);
    expect([0, 1]).toContain(playhead.time);
  });
});

describe('seekPlayhead', () => {
  it.each([NONE, LINEAR, PINGPONG])('stands on the end of a clip of loop mode %i', (loopMode) => {
    const playhead = playheadAt(0.2);
    seekPlayhead(playhead, clipOf(loopMode), 1);
    expect(shown(playhead)).toBe('1');
  });

  it.each([
    ['no loop', NONE, '0.72'],
    ['a linear loop', LINEAR, '0.28'],
    ['a ping-pong loop, which it turns', PINGPONG, '0.44b'],
  ])('folds a time past the end: %s', (_what, loopMode, time) => {
    const playhead = playheadAt(0.2);
    seekPlayhead(playhead, clipOf(loopMode, MEASURED_SECONDS), 1);
    expect(shown(playhead)).toBe(time);
  });

  it('keeps the pass of a time inside the clip', () => {
    const playhead = playheadAt(0.54, 1, true);
    seekPlayhead(playhead, clipOf(PINGPONG), 0.4);
    expect(shown(playhead)).toBe('0.4b');
  });
});

describe('isMovingBack', () => {
  it.each([
    [1, false, false],
    [1, true, true],
    [-1, false, true],
    [-1, true, false],
    [-0, false, true],
  ])('at speed %d, turned %s: %s', (speed, isTurned, isBack) => {
    expect(isMovingBack(playheadAt(0.5, speed, isTurned))).toBe(isBack);
  });
});
