import { describe, expect, it } from 'vitest';
import { physicalDofBlur, PRACTICAL_DOF_DEFAULTS, usesDof } from './depthOfField';

const DEFAULT_LENS = { focalLength: 35, focusDistance: 10, aperture: 16, near: 0.05, far: 4000 };

describe('physicalDofBlur', () => {
  it('blurs nearer than the hyperfocal near limit of the default lens, with the physical transition', () => {
    const blur = physicalDofBlur(DEFAULT_LENS);
    expect(blur).toMatchObject({
      nearEnabled: true,
      nearDistance: 10,
      nearTransition: -1,
      farTransition: -1,
    });
    expect(blur.amount).toBeCloseTo(0.0015366, 6);
  });

  it('blurs nothing far when the far limit is past infinity, as a focus beyond the hyperfocal distance puts it', () => {
    expect(physicalDofBlur(DEFAULT_LENS).farEnabled).toBe(false);
  });

  it('blurs far when the far limit is inside the frustum', () => {
    expect(physicalDofBlur({ ...DEFAULT_LENS, focusDistance: 1, aperture: 1.4 }).farEnabled).toBe(true);
  });

  it('keeps the focus at least 1 mm past the focal length (edge case)', () => {
    expect(physicalDofBlur({ ...DEFAULT_LENS, focusDistance: 0 }).nearDistance).toBeCloseTo(0.036, 6);
  });
});

describe('usesDof', () => {
  it('draws none with both ends off', () => {
    expect(usesDof(PRACTICAL_DOF_DEFAULTS)).toBe(false);
  });

  it('draws none with a zero amount (edge case)', () => {
    expect(usesDof({ ...PRACTICAL_DOF_DEFAULTS, farEnabled: true, amount: 0 })).toBe(false);
  });

  it('draws one with either end on and an amount', () => {
    expect(usesDof({ ...PRACTICAL_DOF_DEFAULTS, nearEnabled: true })).toBe(true);
  });
});
