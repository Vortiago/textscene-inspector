import { describe, expect, it } from 'vitest';
import { commitsPerFrame } from './reactCommits.mjs';

describe('commitsPerFrame', () => {
  it('answers no commits for a steady stretch', () => {
    expect(commitsPerFrame({ commits: 4, frames: 10 }, { commits: 4, frames: 70 })).toBe(0);
  });

  it('rounds a commit every third frame up to one a frame', () => {
    expect(commitsPerFrame({ commits: 0, frames: 0 }, { commits: 1, frames: 3 })).toBe(1);
  });

  it('answers one a frame where the window ends before the last write commits', () => {
    expect(commitsPerFrame({ commits: 0, frames: 0 }, { commits: 8, frames: 9 })).toBe(1);
  });

  it('throws when no frame was drawn between the reads (edge case)', () => {
    expect(() => commitsPerFrame({ commits: 0, frames: 5 }, { commits: 0, frames: 5 })).toThrow(
      'expected frames drawn between the reads, got 0'
    );
  });
});
