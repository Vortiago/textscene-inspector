import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { circleDrawing, segmentDrawing } from '../../../../resources/shapes/shape2d/drawings';
import { sweptParts } from './sweptParts';
import type { MeasuredShape2D } from '../../../../resources/shapes/shape2d';

const TEAL = { r: 0, g: 0.6, b: 0.7, a: 0.42 };
const CIRCLE: MeasuredShape2D = {
  drawing: circleDrawing({ radius: 16 }),
  rect: { x: -16, y: -16, w: 32, h: 32 },
};

/** Where each shape of the sweep starts, from the first point of a segment at the origin. */
function placesOf(target: { x: number; y: number }, size: number) {
  const drawing = segmentDrawing({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
  const parts = sweptParts({ drawing, rect: { x: 0, y: 0, w: size, h: 0 } }, target, TEAL);
  return parts.slice(0, -1).map((part) => part.drawing[0]!.points[0]);
}

const kindsOf = (parts: ReturnType<typeof sweptParts>) =>
  parts.map(({ drawing }) => drawing.map(({ kind }) => kind));
const closeTo = (x: number, y: number) => (at: number) => ({
  x: expect.closeTo(at * x, 5),
  y: expect.closeTo(at * y, 5),
});

describe('sweptParts', () => {
  it('draws 5 circles of radius 16 over a target of 50, then the arrow', () => {
    const parts = sweptParts(CIRCLE, { x: 0, y: 50 }, TEAL);

    expect(kindsOf(parts)).toEqual([...Array<string[]>(5).fill(['fill', 'hairline']), ['stroke', 'fill']]);
  });

  it('spreads the shapes evenly from the origin to the target', () => {
    expect(placesOf({ x: 40, y: 80 }, 60)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1].map(closeTo(40, 80)));
  });

  it('draws three shapes for a target much shorter than the shape', () => {
    expect(placesOf({ x: 0, y: 4 }, 60)).toEqual([0, 0.5, 1].map(closeTo(0, 4)));
  });

  it('draws three shapes on one place and no arrow for a target of zero', () => {
    const parts = sweptParts(CIRCLE, { x: 0, y: 0 }, TEAL);

    expect(kindsOf(parts)).toEqual(Array(3).fill(['fill', 'hairline']));
    expect(new Set(parts.map(({ drawing }) => JSON.stringify(drawing))).size).toBe(1);
  });

  // The cast of an infinite count to `int` gives a negative one on x86, so the loop does not run.
  it('draws the arrow alone for a shape whose rect has no size', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const parts = sweptParts({ ...CIRCLE, rect: { x: 0, y: 0, w: 0, h: 0 } }, { x: 0, y: 50 }, TEAL);

    expect(kindsOf(parts)).toEqual([['stroke', 'fill']]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('at the most steps', () => {
    const castOf = (steps: number) =>
      sweptParts({ ...CIRCLE, rect: { x: 0, y: 0, w: 4, h: 0 } }, { x: 0, y: steps }, TEAL);

    it('draws each shape of a cast of 4096 steps', () => {
      expect(castOf(4096)).toHaveLength(4098);
    });

    it('draws the arrow alone, and warns, for one step more', () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

      expect(kindsOf(castOf(4097))).toEqual([['stroke', 'fill']]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('4097 steps of 49 points are too many'));
      warn.mockRestore();
    });

    it.each([
      [1023, 1023 + 2],
      [1024, 1],
    ])('draws a shape of 512 points at %d steps as %d parts', (steps, count) => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const drawing = [
        { kind: 'fill' as const, points: Array(512).fill({ x: 0, y: 0 }), role: 'shape' as const },
      ];
      const shape = { drawing, rect: { x: 0, y: 0, w: 4, h: 0 } };

      expect(sweptParts(shape, { x: 0, y: steps }, TEAL)).toHaveLength(count);
      warn.mockRestore();
    });
  });
});
