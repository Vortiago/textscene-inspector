import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../repoRoot.mjs';
import { isTestFile, readImporters } from '../../sourceTree.mjs';
import { awaitWorkerAnswer, workerFrameGate } from './workerFrames.mjs';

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

describe('awaitWorkerAnswer', () => {
  it('waits for two frames the worker asks after an input, so its answer has reached the page', async () => {
    let asks = 5;

    await awaitWorkerAnswer(
      pageAsking(() => asks),
      fastClock(() => (asks += 1))
    );

    expect(asks).toBe(7);
  });

  it('waits for nothing on a page with no render worker', async () => {
    const clock = fastClock();

    await awaitWorkerAnswer(
      pageAsking(() => 0),
      clock
    );

    expect(clock.now()).toBe(0);
  });

  it('stops after one wait on an idle worker, which has nothing to answer', async () => {
    const clock = fastClock();

    await awaitWorkerAnswer(
      pageAsking(() => 3),
      clock
    );

    expect(clock.now()).toBe(3000);
  });
});

describe('the scripts that open a context of their own and wait for a worker frame', () => {
  const OPENS_CONTEXT = /\.newContext\(/;
  const WAITS_FOR_FRAME = /\b(?:settleCanvas|settledFrame|awaitInputShown|awaitWorkerAnswer)\(/;
  const roots = ['scripts', 'apps/textscene-web/.claude'].map((dir) => join(REPO_ROOT, dir));
  const openers = [...readImporters(REPO_ROOT, roots)].filter(
    ([path, text]) => !isTestFile(path) && OPENS_CONTEXT.test(text) && WAITS_FOR_FRAME.test(text)
  );

  it('finds the opener of the web gate, so the scan cannot pass on nothing', () => {
    expect(openers.map(([path]) => path)).toContain('scripts/e2e/openFixture.mjs');
  });

  it('install the count, without which a wait returns at once', () => {
    const uncounted = openers.filter(([, text]) => !text.includes('await installWorkerFrameCount(context)'));
    expect(uncounted.map(([path]) => path)).toEqual([]);
  });
});
