import { describe, expect, it } from 'vitest';
import { canvasSdfPlan, canvasSdfRect } from './canvasSdf';

describe('canvasSdfRect', () => {
  it('is the viewport at the default oversize of 120%, grown by an integer margin each side', () => {
    expect(canvasSdfRect({ width: 64, height: 48 }, 1)).toEqual({ x: -12, y: -9, w: 88, h: 66 });
  });

  it('is the viewport itself at 100%', () => {
    expect(canvasSdfRect({ width: 64, height: 48 }, 0)).toEqual({ x: 0, y: 0, w: 64, h: 48 });
  });

  it('doubles the viewport at 200%', () => {
    expect(canvasSdfRect({ width: 10, height: 7 }, 3)).toEqual({ x: -10, y: -7, w: 30, h: 21 });
  });
});

describe('canvasSdfPlan', () => {
  it('allocates at least 1 pixel where the shift leaves none (texture_storage.cpp:4189)', () => {
    const plan = canvasSdfPlan({ x: 0, y: 0, w: 2, h: 9 }, 2);
    expect(plan.size).toEqual({ width: 0, height: 2 });
    expect(plan.textureSize).toEqual({ width: 1, height: 2 });
  });

  it('floods the full-size rect from half its longer side down to 1', () => {
    expect(canvasSdfPlan({ x: -12, y: -9, w: 88, h: 66 }, 0)).toEqual({
      size: { width: 88, height: 66 },
      textureSize: { width: 88, height: 66 },
      shift: 0,
      strides: [64, 32, 16, 8, 4, 2, 1],
    });
  });

  it('shrinks the processed size by a shift at 50% and 25%', () => {
    expect(canvasSdfPlan({ x: -12, y: -9, w: 88, h: 66 }, 1)).toEqual({
      size: { width: 44, height: 33 },
      textureSize: { width: 44, height: 33 },
      shift: 1,
      strides: [32, 16, 8, 4, 2, 1],
    });
    expect(canvasSdfPlan({ x: -12, y: -9, w: 88, h: 66 }, 2).size).toEqual({ width: 22, height: 16 });
  });

  it('floods no round for a rect of one texel', () => {
    expect(canvasSdfPlan({ x: 0, y: 0, w: 1, h: 1 }, 0).strides).toEqual([]);
  });
});
