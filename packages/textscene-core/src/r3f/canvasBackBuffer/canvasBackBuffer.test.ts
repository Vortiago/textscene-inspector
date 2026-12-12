import { describe, expect, it } from 'vitest';
import { copiedRegion } from './canvasBackBuffer';

describe('copiedRegion', () => {
  it('copies the whole target for an empty rect', () => {
    expect(copiedRegion({ x: 0, y: 0, width: 0, height: 0 }, 640, 360)).toEqual({
      x: 0,
      y: 0,
      width: 640,
      height: 360,
    });
  });

  it('clips a rect to the target', () => {
    expect(copiedRegion({ x: -10, y: 300, width: 100, height: 100 }, 640, 360)).toEqual({
      x: 0,
      y: 300,
      width: 90,
      height: 60,
    });
  });

  it('copies nothing for a rect outside the target', () => {
    expect(copiedRegion({ x: 700, y: 0, width: 50, height: 50 }, 640, 360)).toBeNull();
  });
});
