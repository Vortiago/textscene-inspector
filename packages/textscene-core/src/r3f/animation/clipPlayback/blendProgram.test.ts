import { describe, expect, it } from 'vitest';
import { clipIn, leadClip, type ProgramClip } from './blendProgram';

const programClip = (clip: string, weight: number): ProgramClip => ({ clip, weight, timeScale: 1 });
const LEFT = programClip('left', 0.25);
const RIGHT = programClip('right', 0.75);

describe('leadClip', () => {
  it('picks the heaviest clip', () => {
    expect(leadClip([LEFT, RIGHT])).toBe(RIGHT);
  });

  it('keeps the first of two equal weights', () => {
    const first = programClip('first', 0.5);
    expect(leadClip([first, programClip('second', 0.5)])).toBe(first);
  });

  it('is null for an empty program', () => {
    expect(leadClip([])).toBeNull();
  });
});

describe('clipIn', () => {
  it('finds a clip by its name', () => {
    expect(clipIn([LEFT, RIGHT], 'right')).toBe(RIGHT);
  });

  it('is null for a clip outside the program', () => {
    expect(clipIn([LEFT], 'right')).toBeNull();
  });

  it('is null in an empty program', () => {
    expect(clipIn([], 'left')).toBeNull();
  });
});
