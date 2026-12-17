import { afterEach, describe, expect, it, vi } from 'vitest';
import { scratchCanvas } from './scratchCanvas';

afterEach(() => vi.unstubAllGlobals());

describe('scratchCanvas', () => {
  it('makes the page’s own canvas element at the size asked', () => {
    const canvas = scratchCanvas(12, 7);

    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(canvas).toMatchObject({ width: 12, height: 7 });
  });

  it('makes an OffscreenCanvas in a render worker, which has no document', () => {
    class FakeOffscreenCanvas {
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
    }
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);

    expect(scratchCanvas(12, 7)).toEqual(new FakeOffscreenCanvas(12, 7));
  });

  it('answers null with neither', () => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('OffscreenCanvas', undefined);

    expect(scratchCanvas(1, 1)).toBeNull();
  });
});
