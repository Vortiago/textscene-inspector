import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDER_TIMEOUT_MS } from './pollInk.mjs';
import { stillShot } from './stillShot.mjs';

/** A page whose viewport shows the frame that `nextFrame` gives, and whose wait moves the faked clock. */
function pageShowing(nextFrame) {
  return {
    locator: () => ({ screenshot: async () => Buffer.from(nextFrame()) }),
    waitForTimeout: async (ms) => vi.setSystemTime(Date.now() + ms),
  };
}

describe('stillShot', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('answers the first shot that equals the one before it', async () => {
    const frames = ['blank', 'half', 'whole', 'whole', 'later'];
    expect((await stillShot(pageShowing(() => frames.shift()))).toString()).toBe('whole');
  });

  it('throws when the view still moves at the deadline, and gives no picture of it', async () => {
    let frame = 0;
    await expect(stillShot(pageShowing(() => String(frame++)))).rejects.toThrow(
      new RegExp(
        `expected two equal shots of #viewport in a row within ${RENDER_TIMEOUT_MS} ms, got \\d+ that`
      )
    );
  });
});
