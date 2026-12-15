// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadedAt(search: string) {
  window.history.replaceState(null, '', search || '/');
  vi.resetModules();
  return import('./drawnWithout');
}

afterEach(() => window.history.replaceState(null, '', '/'));

describe('pageDrawsWithout', () => {
  it('draws without the part the page names', async () => {
    const { pageDrawsWithout } = await loadedAt('?fixture=dungeon&without=shadows');
    expect(pageDrawsWithout('shadows')).toBe(true);
  });

  it.each(['', '?without=lights'])('draws every part for the page %o', async (search) => {
    const { pageDrawsWithout } = await loadedAt(search);
    expect(pageDrawsWithout('shadows')).toBe(false);
  });

  it('draws without the part named in the URL the page sent to its render worker', async () => {
    const { pageDrawsWithout } = await loadedAt('');
    const { servePageEnvironment } = await import('../../utils/pageEnvironment');
    servePageEnvironment({ url: 'https://page.test/?without=shadows', hasTouchscreen: false });

    expect(pageDrawsWithout('shadows')).toBe(true);
  });
});
