import { describe, expect, it, vi } from 'vitest';
import { appearsWithin } from './waits.mjs';

/** A locator whose wait settles as `wait` does. */
const locatorWaiting = (wait) => ({ waitFor: vi.fn(wait) });

describe('appearsWithin', () => {
  it('answers true when the element appears', async () => {
    expect(
      await appearsWithin(
        locatorWaiting(async () => {}),
        100
      )
    ).toBe(true);
  });

  it('answers false when the wait times out', async () => {
    const locator = locatorWaiting(async () => {
      throw new Error('Timeout 100ms exceeded');
    });

    expect(await appearsWithin(locator, 100)).toBe(false);
  });

  it("leaves the timeout to Playwright's default when none is given (edge case)", async () => {
    const locator = locatorWaiting(async () => {});

    await appearsWithin(locator);

    expect(locator.waitFor).toHaveBeenCalledWith({ timeout: undefined });
  });
});
