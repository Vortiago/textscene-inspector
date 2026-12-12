import { describe, expect, it } from 'vitest';
import { lastFrameLevelSize, lastFrameShape, ssrLastFrameLevel } from './screenSpaceLastFrame';

const FRAME = { width: 955, height: 756 };

describe('lastFrameShape', () => {
  it('halves the frame for a half-size SSR alone, with integer division', () => {
    expect(lastFrameShape(FRAME, false, true)).toEqual({ width: 477, height: 378, levels: 1 });
  });

  it('keeps the full frame with six levels while SSIL reads it, whatever the SSR size', () => {
    expect(lastFrameShape(FRAME, true, true)).toEqual({ width: 955, height: 756, levels: 6 });
  });
});

describe('lastFrameLevelSize', () => {
  it('halves each side per level, rounding down, as a texture level does', () => {
    expect(lastFrameLevelSize(lastFrameShape(FRAME, true, false), 5)).toEqual({ width: 29, height: 23 });
  });
});

describe('ssrLastFrameLevel', () => {
  it('reads level 1 where SSIL keeps the frame whole for a half-size trace', () => {
    expect(ssrLastFrameLevel(lastFrameShape(FRAME, true, true), { width: 477, height: 378 })).toBe(1);
  });

  it('reads level 0 where the frame is at the trace size', () => {
    expect(ssrLastFrameLevel(lastFrameShape(FRAME, false, true), { width: 477, height: 378 })).toBe(0);
  });
});
