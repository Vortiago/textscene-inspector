import { describe, expect, it } from 'vitest';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import type { Rect2 } from '../../../godot/math/rect2';
import { MEASURED_SHAPE_2D, type MeasuredShape2D } from './decode';
import { boundsOf, centredRect, separationRayRect, worldBoundaryLines } from './rects';

const close = ({ x, y, w, h }: Rect2) => [x, y, w, h].map((side) => Number(side.toFixed(3)));

const row = (className: string, body: string, expected: number[]) => ({
  kind: MEASURED_SHAPE_2D,
  className,
  body,
  summarise: ({ rect }: MeasuredShape2D) => close(rect),
  expected,
});

// What Godot 4.6.3 printed for `get_rect()` on the same shapes.
describeKindFromEveryOrigin([
  row('RectangleShape2D', 'size = Vector2(40, 60)', [-20, -30, 40, 60]),
  row('CircleShape2D', 'radius = 5', [-5, -5, 10, 10]),
  row('CapsuleShape2D', 'radius = 10\nheight = 40', [-10, -20, 20, 40]),
  row('SegmentShape2D', 'a = Vector2(30, 2)\nb = Vector2(-1, 40)', [-1, 2, 31, 38]),
  row('ConvexPolygonShape2D', 'points = PackedVector2Array(5, 5, 10, 0, -5, 8)', [-5, 0, 15, 8]),
  row('ConvexPolygonShape2D', '', [0, 0, 0, 0]),
  row('ConcavePolygonShape2D', 'segments = PackedVector2Array(3, 4, 10, 0, 10, 0, 5, -8)', [3, -8, 7, 12]),
  row('WorldBoundaryShape2D', 'normal = Vector2(0.6, -0.8)\ndistance = 12.0', [-72.8, -69.6, 160, 120]),
  row('SeparationRayShape2D', 'length = 30.0', [-2.828, -2.828, 5.657, 35.657]),
  row('SeparationRayShape2D', 'length = -30.0', [-2.828, -32.828, 5.657, 35.657]),
]);

describe('worldBoundaryLines', () => {
  it.each([
    ['the default normal', { normal: { x: 0, y: -1 }, distance: 0 }, [100, 0, -100, 0, 0, 0, 0, -30]],
    ['a distance', { normal: { x: 0, y: -1 }, distance: 12 }, [100, -12, -100, -12, 0, -12, 0, -42]],
    ['a normal of zero', { normal: { x: 0, y: 0 }, distance: 12 }, [0, 0, 0, 0, 0, 0, 0, 0]],
  ])('gives the boundary, then the arrow, for %s', (_case, boundary, expected) => {
    const ends = worldBoundaryLines(boundary).flat();

    expect(ends.flatMap(({ x, y }) => [x + 0, y + 0])).toEqual(expected);
  });
});

describe('centredRect', () => {
  it.each([
    ['a size', { x: 40, y: 60 }, { x: -20, y: -30, w: 40, h: 60 }],
    ['a side of one pixel', { x: 1, y: 1 }, { x: -0.5, y: -0.5, w: 1, h: 1 }],
    ['a negative side', { x: -4, y: 2 }, { x: 2, y: -1, w: -4, h: 2 }],
  ])('puts the centre of %s on the origin', (_case, size, expected) => {
    expect(centredRect(size)).toEqual(expected);
  });
});

describe('the size of a rect', () => {
  it.each([
    ['a centred rect', centredRect({ x: 8.1, y: 10.8 })],
    ['a separation ray', separationRayRect({ length: 30.1 })],
  ])('is stored in float32 for %s, as the steps of a cast divide by it', (_case, { w, h }) => {
    expect([w, h]).toEqual([Math.fround(w), Math.fround(h)]);
  });
});

describe('separationRayRect', () => {
  it.each([
    [30, [-2.828, -2.828, 5.657, 35.657]],
    [0, [-2.828, -2.828, 5.657, 5.657]],
    [-30, [-2.828, -32.828, 5.657, 35.657]],
  ])('grows the ray of length %d by the half width of its arrow', (length, expected) => {
    expect(close(separationRayRect({ length }))).toEqual(expected);
  });
});

describe('boundsOf', () => {
  it('holds each point', () => {
    const points = [
      { x: 5, y: 5 },
      { x: 10, y: 0 },
      { x: -5, y: 8 },
    ];

    expect(boundsOf(points)).toEqual({ x: -5, y: 0, w: 15, h: 8 });
  });

  it('stores its size in float32, where a double differs (edge case)', () => {
    const ends = [
      { x: 0.1, y: 0 },
      { x: 0.3, y: 0 },
    ];

    expect(boundsOf(ends).w).toBe(Math.fround(Math.fround(0.3) - Math.fround(0.1)));
  });

  it('is the zero rect for no points (edge case)', () => {
    expect(boundsOf([])).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});
