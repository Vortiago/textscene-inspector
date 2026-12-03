import { describe, expect, it } from 'vitest';
import { formatFrameView, frameViewsClose, parseFrameView } from './stage2D.mjs';

describe('parseFrameView', () => {
  it('reads the pan and zoom of a frame transform', () => {
    expect(parseFrameView('translate(108px, -68.5px) scale(0.6)')).toEqual({ x: 108, y: -68.5, zoom: 0.6 });
  });

  it('reads a pan written with an exponent', () => {
    expect(parseFrameView('translate(1e-7px, 2px) scale(1)')).toEqual({ x: 1e-7, y: 2, zoom: 1 });
  });

  it('reads no view from a transform of another shape', () => {
    expect(parseFrameView('none')).toBeNull();
  });
});

describe('frameViewsClose', () => {
  it('takes views within the tolerance as close', () => {
    expect(frameViewsClose({ x: 1, y: 2, zoom: 1 }, { x: 1 + 1e-9, y: 2, zoom: 1 }, 1e-6)).toBe(true);
  });

  it('takes no view as close to a view', () => {
    expect(frameViewsClose(null, { x: 1, y: 2, zoom: 1 }, 1e-6)).toBe(false);
  });
});

describe('formatFrameView', () => {
  it('names the pan and the zoom', () => {
    expect(formatFrameView({ x: 1, y: 2, zoom: 0.5 })).toBe('pan (1, 2) zoom 0.5');
  });
});
