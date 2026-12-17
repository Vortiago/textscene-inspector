import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageEnvironment, pageSearch, servePageEnvironment } from './pageEnvironment';

afterEach(() => {
  servePageEnvironment(null);
  vi.unstubAllGlobals();
});

describe('pageEnvironment', () => {
  it('reads the page it runs on', () => {
    expect(pageEnvironment()).toEqual({
      url: window.location.href,
      hasTouchscreen: 'ontouchstart' in window,
    });
  });

  it('answers what the page sent, in a render worker, whose own location is its script', () => {
    servePageEnvironment({ url: 'https://page.test/?without=shadows', hasTouchscreen: true });

    expect(pageEnvironment()).toEqual({ url: 'https://page.test/?without=shadows', hasTouchscreen: true });
  });

  it('answers no URL and no touchscreen with neither a page nor a sent environment', () => {
    vi.stubGlobal('window', undefined);

    expect(pageEnvironment()).toEqual({ url: '', hasTouchscreen: false });
  });
});

describe('pageSearch', () => {
  it('answers the query of the URL the page sent', () => {
    servePageEnvironment({ url: 'https://page.test/view?without=shadows', hasTouchscreen: false });

    expect(pageSearch()).toBe('?without=shadows');
  });

  it('answers empty where there is no page', () => {
    vi.stubGlobal('window', undefined);

    expect(pageSearch()).toBe('');
  });
});
