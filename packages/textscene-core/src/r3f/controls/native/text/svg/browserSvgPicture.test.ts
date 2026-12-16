import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  browserSvgDraw,
  browserSvgPictureDrawer,
  drawSvgGlyphsOnPage,
  type SvgDraw,
} from './browserSvgPicture';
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
const NAMESPACED_DOCUMENT = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="2"/></svg>';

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

describe('browserSvgDraw', () => {
  const BOX = { x: 1, y: 1, width: 4, height: 2 };

  /** A canvas and an image that record what the draw hands them. */
  function stubBrowserDrawing(decode: () => Promise<void>) {
    const texels = new Uint8ClampedArray(32).fill(7);
    const drawn: number[][] = [];
    const context = {
      drawImage: (_image: unknown, ...rect: number[]) => drawn.push(rect),
      getImageData: () => ({ data: texels }),
    };
    class FakeCanvas {
      width = 1;
      height = 1;
      getContext = () => context;
    }
    class FakeImage {
      src = '';
      decode = decode;
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:glyph', revokeObjectURL: () => {} });
    return { texels, drawn };
  }

  it('is null where the page has no offscreen canvas', () => {
    vi.stubGlobal('OffscreenCanvas', undefined);

    expect(browserSvgDraw()).toBeNull();
  });

  it('reads back the picture it drew at the placement size', async () => {
    const { texels, drawn } = stubBrowserDrawing(async () => {});

    expect(await browserSvgDraw()!(NAMESPACED_DOCUMENT, BOX, PLACEMENT)).toBe(texels);
    expect(drawn).toEqual([[0, 0, 4, 2]]);
  });

  it('is null for text that holds no svg', async () => {
    stubBrowserDrawing(async () => {});

    expect(await browserSvgDraw()!('not a document', BOX, PLACEMENT)).toBeNull();
  });

  it('is null for a document the browser cannot decode', async () => {
    stubBrowserDrawing(() => Promise.reject(new Error('broken image')));

    expect(await browserSvgDraw()!(NAMESPACED_DOCUMENT, BOX, PLACEMENT)).toBeNull();
  });
});
