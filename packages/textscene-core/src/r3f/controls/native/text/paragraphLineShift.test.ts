import { describe, expect, it } from 'vitest';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import { paragraphLineShiftPx } from './paragraphLineShift';

const {
  HORIZONTAL_ALIGNMENT_FILL,
  HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_RIGHT,
} = HorizontalAlignment;

describe('paragraphLineShiftPx', () => {
  it.each([0, -1])('leaves a line at the origin for a box of width %i', (boxWidthPx) => {
    expect(paragraphLineShiftPx(30, boxWidthPx, HORIZONTAL_ALIGNMENT_RIGHT, false)).toBe(0);
  });

  it('leaves a left-aligned line at the origin under right-to-left text', () => {
    expect(paragraphLineShiftPx(30, 100, HORIZONTAL_ALIGNMENT_LEFT, true)).toBe(0);
  });

  it.each([
    [30, 0],
    [100, 35],
    [101, 35],
  ])('centres a line of width 30 in a box of width %i', (boxWidthPx, shiftPx) => {
    expect(paragraphLineShiftPx(30, boxWidthPx, HORIZONTAL_ALIGNMENT_CENTER, false)).toBe(shiftPx);
  });

  it('leaves an overflowing left-to-right centred line at the origin', () => {
    expect(paragraphLineShiftPx(40, 30, HORIZONTAL_ALIGNMENT_CENTER, false)).toBe(0);
  });

  it('ends an overflowing right-to-left centred line at the right edge', () => {
    expect(paragraphLineShiftPx(40, 30, HORIZONTAL_ALIGNMENT_CENTER, true)).toBe(-10);
  });

  it.each([
    [100, 70],
    [20, -10],
  ])(
    'ends a right-aligned line of width 30 at the right edge of a box of width %i',
    (boxWidthPx, shiftPx) => {
      expect(paragraphLineShiftPx(30, boxWidthPx, HORIZONTAL_ALIGNMENT_RIGHT, false)).toBe(shiftPx);
    }
  );

  it('leaves a left-to-right FILL line at the origin', () => {
    expect(paragraphLineShiftPx(30, 100, HORIZONTAL_ALIGNMENT_FILL, false)).toBe(0);
  });

  it('ends a right-to-left FILL line at the right edge', () => {
    expect(paragraphLineShiftPx(30, 100, HORIZONTAL_ALIGNMENT_FILL, true)).toBe(70);
  });
});
