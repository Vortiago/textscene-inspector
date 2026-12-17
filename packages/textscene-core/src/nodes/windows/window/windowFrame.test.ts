import { describe, expect, it } from 'vitest';
import { windowFrameOf } from './windowFrame';

const PLACE = { x: 30, y: 40, w: 240, h: 160 };
const SCALE = {
  renderSize: { x: 240, y: 160 },
  sizeOverride: { x: 0, y: 0 },
  layoutSize: { x: 240, y: 160 },
  canvasScale: 1,
  drawRect: { x: 0, y: 0, w: 240, h: 160 },
};

describe('windowFrameOf', () => {
  it('places an unscaled window’s canvas at the window', () => {
    expect(windowFrameOf(PLACE, SCALE)).toEqual({
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 30, ty: 40 },
      visibleSize: { x: 240, y: 160 },
    });
  });

  it('stretches a 2D override over the draw rect, past the bars', () => {
    const scale = { ...SCALE, sizeOverride: { x: 120, y: 60 }, drawRect: { x: 0, y: 20, w: 240, h: 120 } };
    expect(windowFrameOf(PLACE, scale)).toEqual({
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 30, ty: 60 },
      visibleSize: { x: 120, y: 60 },
    });
  });

  it('draws the canvas of a factor-2 window twice as large', () => {
    const scale = { ...SCALE, canvasScale: 2 };
    expect(windowFrameOf(PLACE, scale)).toEqual({
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 30, ty: 40 },
      visibleSize: { x: 120, y: 80 },
    });
  });
});
