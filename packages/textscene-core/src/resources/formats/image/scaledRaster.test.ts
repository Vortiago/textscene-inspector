import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawnAtScale } from './scaledRaster';

/** A canvas element whose 2D context records its draws. */
function stubCanvasElement(context: object | null) {
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) };
  vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
  return canvas;
}

afterEach(() => vi.restoreAllMocks());

describe('drawnAtScale', () => {
  it('draws the image on a canvas of the scaled size', () => {
    const drawImage = vi.fn();
    const canvas = stubCanvasElement({ drawImage });
    const image = { naturalWidth: 10, naturalHeight: 4 } as unknown as CanvasImageSource;

    expect(drawnAtScale(image, 2.5)).toBe(canvas);
    expect([canvas.width, canvas.height]).toEqual([25, 10]);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 25, 10);
  });

  it('rounds a scaled size below one pixel up to one', () => {
    const canvas = stubCanvasElement({ drawImage: vi.fn() });
    drawnAtScale({ width: 3, height: 3 } as unknown as CanvasImageSource, 0.01);
    expect([canvas.width, canvas.height]).toEqual([1, 1]);
  });

  it('gives null for an image with no size', () => {
    stubCanvasElement({ drawImage: vi.fn() });
    expect(drawnAtScale({ width: 0, height: 0 } as unknown as CanvasImageSource, 2)).toBeNull();
  });

  it('gives null when the canvas has no 2D context', () => {
    stubCanvasElement(null);
    expect(drawnAtScale({ width: 4, height: 4 } as unknown as CanvasImageSource, 2)).toBeNull();
  });
});
