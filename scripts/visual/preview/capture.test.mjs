import { describe, expect, it } from 'vitest';
import { openScene } from './capture.mjs';

const SITE = 'http://localhost:4173';
const FILE = 'a b.tscn';

function recordingPage({ request = true, error } = {}) {
  const steps = [];
  let intercept;
  let opened;
  const page = {
    route(match, handler) {
      expect(match(new URL('/fixtures/a%20b.tscn', SITE))).toBe(true);
      expect(match(new URL('/fixtures/other.tscn', SITE))).toBe(false);
      intercept = handler;
    },
    unroute(_match, handler) {
      expect(handler).toBe(intercept);
      steps.push('released');
    },
    async goto(url) {
      opened = url;
      if (request && intercept)
        await intercept({
          fallback: () => steps.push('scene'),
          abort: () => steps.push('abort'),
        });
    },
    url: () => opened,
    waitForLoadState: async () => {},
    waitForFunction: async () => {},
    async evaluate(_pin, time) {
      if (error) throw error;
      steps.push(time);
    },
    locator: () => ({ first: () => ({ waitFor: async () => {} }), count: () => 1 }),
  };
  return { page, steps };
}

describe('openScene shader time', () => {
  it.each([0, 3.2])('pins %s before the scene can draw a one-shot viewport', async (shaderTime) => {
    const { page, steps } = recordingPage();
    await openScene(page, SITE, FILE, { shaderTime });
    expect(steps).toEqual([shaderTime, 'scene', 'released']);
  });

  it('does not hold the scene during playback', async () => {
    const { page, steps } = recordingPage();
    await openScene(page, SITE, FILE);
    expect(steps).toEqual([]);
  });

  it('aborts the request and releases the page when pinning fails', async () => {
    const { page, steps } = recordingPage({ error: new Error('clock failed') });
    await expect(openScene(page, SITE, FILE, { shaderTime: 1 })).rejects.toThrow('clock failed');
    expect(steps).toEqual(['abort', 'released']);
  });

  it('refuses to capture a scene it did not intercept', async () => {
    const { page } = recordingPage({ request: false });
    await expect(openScene(page, SITE, FILE, { shaderTime: 2 })).rejects.toThrow('Missing scene request');
  });
});
