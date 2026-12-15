import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserSvgPictureDrawer, drawSvgGlyphsOnPage, type SvgDraw } from './browserSvgPicture';
import type { SvgGlyphPlacement } from './svgGlyphPlacement';

const PLACEMENT: SvgGlyphPlacement = {
  pictureWidth: 4,
  pictureHeight: 2,
  width: 4,
  rows: 2,
  left: 0,
  top: 2,
};
const DOCUMENT = '<svg><rect x="1" y="1" width="4" height="2"/></svg>';

afterEach(() => {
  drawSvgGlyphsOnPage(null);
  vi.unstubAllGlobals();
});

describe('browserSvgPictureDrawer in a render worker', () => {
  it('draws nothing where neither the page nor a document draws', () => {
    vi.stubGlobal('DOMParser', undefined);

    expect(browserSvgPictureDrawer()).toBeNull();
  });

  it('measures the box itself and has the page draw the glyph', async () => {
    vi.stubGlobal('DOMParser', undefined);
    const asked: Parameters<SvgDraw>[] = [];
    const texels = new Uint8ClampedArray(32);
    drawSvgGlyphsOnPage(async (...args) => {
      asked.push(args);
      return texels;
    });

    const picture = browserSvgPictureDrawer()!.picture(DOCUMENT)!;

    expect(picture.box).toEqual({ x: 1, y: 1, width: 4, height: 2 });
    expect(await picture.draw(PLACEMENT)).toBe(texels);
    expect(asked).toEqual([[DOCUMENT, picture.box, PLACEMENT]]);
  });
});
