import { describe, expect, it } from 'vitest';
import { workerFrameGate } from './workerFrames.mjs';

/** A page whose worker has asked `asks()` frames, read through `evaluate` as the browser counter is. */
function pageAsking(asks) {
  return { evaluate: async () => asks() };
}

/** A clock whose sleep passes at once, running `onSleep` as the time a frame takes. */
const fastClock = (onSleep = () => {}) => {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      onSleep();
    },
  };
};

describe('workerFrameGate', () => {
  it('waits for two frames the worker draws after the last shot, so two shots never show one frame', async () => {
    let asks = 5;
    const gate = workerFrameGate(
      pageAsking(() => asks),
      fastClock(() => (asks += 1))
    );
    await gate.markShot();

    await gate.awaitFrames();

    expect(asks).toBe(7);
  });

  it('waits for nothing on a page with no render worker', async () => {
    const clock = fastClock();
    const gate = workerFrameGate(
      pageAsking(() => 0),
      clock
    );
    await gate.markShot();

    await gate.awaitFrames();

    expect(clock.now()).toBe(0);
  });

  it('stops waiting once an idle worker draws nothing for a whole wait', async () => {
    const clock = fastClock();
    const gate = workerFrameGate(
      pageAsking(() => 3),
      clock
    );
    await gate.markShot();
    await gate.awaitFrames();
    const afterFirstWait = clock.now();

    await gate.awaitFrames();

    expect(clock.now()).toBe(afterFirstWait);
  });
});
