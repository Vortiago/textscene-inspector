import { describe, expect, it } from 'vitest';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import type { Rect2 } from '../../../godot/math/rect2';
import { centredRect, separationRayRect, SHAPE_2D_RECT, worldBoundaryLines } from './rects';

const close = ({ x, y, w, h }: Rect2) => [x, y, w, h].map((side) => Number(side.toFixed(3)));

const row = (className: string, body: string, expected: number[]) => ({
  kind: SHAPE_2D_RECT,
  className,
  body,
  summarise: close,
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

describe('separationRayRect', () => {
  it.each([
    [30, [-2.828, -2.828, 5.657, 35.657]],
    [0, [-2.828, -2.828, 5.657, 5.657]],
    [-30, [-2.828, -32.828, 5.657, 35.657]],
  ])('grows the ray of length %d by the half width of its arrow', (length, expected) => {
    expect(close(separationRayRect({ length }))).toEqual(expected);
  });
});
