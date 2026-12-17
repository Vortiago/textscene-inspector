import { describe, expect, it } from 'vitest';
import { clickedItemOfText } from '../../../../r3f/editRect/selectsOnClick.testkit';
import { collisionShape2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

const shape = (type: string, properties = '') => `[sub_resource type="${type}" id="s"]\n${properties}\n`;

describe('collisionShape2DSelectsOnClick', () => {
  it.each([
    ['inside a rectangle', shape('RectangleShape2D', 'size = Vector2(40, 20)'), { x: 19, y: 9 }, true],
    ['outside a rectangle', shape('RectangleShape2D', 'size = Vector2(40, 20)'), { x: 21, y: 0 }, false],
    ['within a circle and the tolerance', shape('CircleShape2D', 'radius = 10.0'), { x: 17, y: 0 }, true],
    ['past a circle and the tolerance', shape('CircleShape2D', 'radius = 10.0'), { x: 18, y: 0 }, false],
    ['inside a capsule cap', shape('CapsuleShape2D', 'radius = 10.0\nheight = 40.0'), { x: 0, y: 18 }, true],
    ['outside a capsule', shape('CapsuleShape2D', 'radius = 10.0\nheight = 40.0'), { x: 11, y: 0 }, false],
    [
      'near a segment',
      shape('SegmentShape2D', 'a = Vector2(0, 0)\nb = Vector2(100, 0)'),
      { x: 50, y: 7 },
      true,
    ],
    [
      'at the tolerance of a segment',
      shape('SegmentShape2D', 'a = Vector2(0, 0)\nb = Vector2(100, 0)'),
      { x: 50, y: 8 },
      false,
    ],
    [
      'inside a convex polygon',
      shape('ConvexPolygonShape2D', 'points = PackedVector2Array(0, 0, 100, 0, 0, 100)'),
      { x: 20, y: 20 },
      true,
    ],
    [
      'near a concave polygon segment',
      shape('ConcavePolygonShape2D', 'segments = PackedVector2Array(0, 0, 100, 0)'),
      { x: 50, y: 5 },
      true,
    ],
    [
      'inside a concave polygon, off its segments',
      shape(
        'ConcavePolygonShape2D',
        'segments = PackedVector2Array(0, 0, 100, 0, 100, 0, 0, 100, 0, 100, 0, 0)'
      ),
      { x: 30, y: 30 },
      false,
    ],
    ['on a world boundary line', shape('WorldBoundaryShape2D'), { x: 90, y: 0 }, true],
    ['past a world boundary line end', shape('WorldBoundaryShape2D'), { x: 110, y: 0 }, false],
    ['on a world boundary normal', shape('WorldBoundaryShape2D'), { x: 0, y: -25 }, true],
    ['in a separation ray rect', shape('SeparationRayShape2D', 'length = 20.0'), { x: 2, y: 22 }, true],
    ['past a separation ray rect', shape('SeparationRayShape2D', 'length = 20.0'), { x: 3, y: 0 }, false],
  ])('%s', (_case, subResource, point, isSelected) => {
    const item = clickedItemOfText('CollisionShape2D', 'shape = SubResource("s")', {
      subResources: subResource,
    });
    expect(collisionShape2DSelectsOnClick(item, point, TOLERANCE)).toBe(isSelected);
  });

  it('refuses a node with no shape', () => {
    expect(
      collisionShape2DSelectsOnClick(clickedItemOfText('CollisionShape2D', ''), { x: 0, y: 0 }, TOLERANCE)
    ).toBe(false);
  });
});
