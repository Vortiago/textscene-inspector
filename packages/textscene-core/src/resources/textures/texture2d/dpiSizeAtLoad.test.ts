import { afterEach, describe, expect, it, vi } from 'vitest';
import { dpiTextureSize } from './dpiSizeAtLoad';

afterEach(() => vi.unstubAllGlobals());

describe('dpiTextureSize', () => {
  it('sizes a document with no view box by its shapes, where a render worker has no DOMParser', () => {
    vi.stubGlobal('DOMParser', undefined);

    expect(
      dpiTextureSize({ source: '<svg><rect x="2" y="3" width="10" height="6"/></svg>', scale: 1 })
    ).toEqual({
      x: 10,
      y: 6,
    });
  });
});
