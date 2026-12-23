import { describe, expect, it } from 'vitest';
import { Convergence } from './convergence';

/** One step, then one frame for each of Godot's 16 jitters. */
const STILL_FOG_FRAMES = 17;

function drawn(convergence: Convergence, framesLeft: readonly number[]): Convergence {
  framesLeft.forEach((frames) => convergence.frameDrawn(frames));
  return convergence;
}

const countdownFrom = (frames: number) =>
  Array.from({ length: frames + 1 }, (_, drawnFrames) => frames - drawnFrames);

const restarts = (count: number) => Array.from({ length: count }, () => 16);

describe('Convergence', () => {
  it('has nothing to converge on before its first frame', () => {
    expect(new Convergence().isConverging).toBe(false);
  });

  it('converges until a frame leaves no frame to draw', () => {
    const countdown = countdownFrom(16);
    const convergence = drawn(new Convergence(), countdown.slice(0, -1));
    expect(convergence.isConverging).toBe(true);

    convergence.frameDrawn(0);
    expect(convergence.isConverging).toBe(false);
  });

  it('starts from the frames a view still has to draw', () => {
    expect(new Convergence(5).isConverging).toBe(true);
  });

  it('waits for a countdown longer than its restarts, such as the captures of 64 reflection probes', () => {
    const convergence = drawn(new Convergence(), countdownFrom(73).slice(0, -1));

    expect(convergence.isConverging).toBe(true);
  });

  it('is final once a playing view has restarted in as many frames as a still fog takes', () => {
    const convergence = drawn(new Convergence(), restarts(STILL_FOG_FRAMES - 1));
    expect(convergence.isConverging).toBe(true);

    convergence.frameDrawn(16);
    expect(convergence.isConverging).toBe(false);
  });

  it('stays final while a playing view rests between two moves, so its mark does not flicker', () => {
    const convergence = drawn(new Convergence(), restarts(STILL_FOG_FRAMES));

    const marks = [15, 16, 15, 0, 16].map((framesLeft) => drawn(convergence, [framesLeft]).isConverging);

    expect(marks).toEqual([false, false, false, false, false]);
  });

  it('converges again after a change from outside, however long the view has played', () => {
    const convergence = drawn(new Convergence(), restarts(100));

    convergence.startOver();

    expect(convergence.isConverging).toBe(true);
  });

  it('converges through a move longer than its restarts that each starts over, such as an orbit', () => {
    const convergence = new Convergence();
    for (let frame = 0; frame < 100; frame++) {
      convergence.startOver();
      convergence.frameDrawn(16);
    }

    expect(convergence.isConverging).toBe(true);
    expect(drawn(convergence, countdownFrom(15)).isConverging).toBe(false);
  });
});
