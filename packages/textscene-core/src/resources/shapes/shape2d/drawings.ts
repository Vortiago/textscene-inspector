/**
 * The `draw()` of each Shape2D class (`scene/resources/2d/*_shape_2d.cpp`), as a drawing. Each
 * builder takes the decoded properties of its class and gives the commands in Godot's draw order.
 */

import {
  normalizedVector2,
  vector2Length,
  vector2Scaled,
  vector2Sub,
  type Vector2,
} from '../../../godot/math/vector';
import { clamp } from '../../../godot/math/math';
import {
  transform2DBasisXform,
  transform2DFromParts,
  transform2DXform,
} from '../../../godot/math/transform2d';
import type { CapsuleShape2DProperties } from '../capsuleshape2d/types';
import type { CircleShape2DProperties } from '../circleshape2d/types';
import type { ConcavePolygonShape2DProperties } from '../concavepolygonshape2d/types';
import type { ConvexPolygonShape2DProperties } from '../convexpolygonshape2d/types';
import type { RectangleShape2DProperties } from '../rectangleshape2d/types';
import type { SegmentShape2DProperties } from '../segmentshape2d/types';
import type { SeparationRayShape2DProperties } from '../separationrayshape2d/types';
import type { WorldBoundaryShape2DProperties } from '../worldboundaryshape2d/types';
import { lineCommand, type ShapeCommand, type ShapeDrawing } from './drawing';
import { capsulePoints, circlePoints, rectanglePoints } from './outlines';
import { WORLD_BOUNDARY_SHAPE_2D_SOLID_HALF_LENGTH } from '../../../godot/scene/worldBoundaryShape.js';

/** A polygon, and with `debug/shapes/collision/draw_2d_outlines` (default on, `scene_tree.cpp:2035`) its outline. */
function filledWithOutline(points: readonly Vector2[]): ShapeDrawing {
  return [
    { kind: 'fill', points, role: 'shape' },
    { kind: 'hairline', points: [...points, points[0]!], role: 'opaque' },
  ];
}

export function rectangleDrawing({ size }: RectangleShape2DProperties): ShapeDrawing {
  return filledWithOutline(rectanglePoints(size));
}

export function circleDrawing({ radius }: CircleShape2DProperties): ShapeDrawing {
  return filledWithOutline(circlePoints(radius));
}

export function capsuleDrawing({ radius, height }: CapsuleShape2DProperties): ShapeDrawing {
  return filledWithOutline(capsulePoints(radius, height));
}

const ORIGIN: Vector2 = { x: 0, y: 0 };

/** `Transform2D::rotate` about `origin`, at unit scale. */
function rotation(angle: number, origin: Vector2 = ORIGIN) {
  return transform2DFromParts(angle, { x: 1, y: 1 }, 0, origin);
}

const SEGMENT_LINE_WIDTH = 3;
const CONCAVE_LINE_WIDTH = 2;

/** `segment_shape_2d.cpp:74-76`. */
export function segmentDrawing({ a, b }: SegmentShape2DProperties): ShapeDrawing {
  return [lineCommand(a, b, SEGMENT_LINE_WIDTH)];
}

/** `convex_polygon_shape_2d.cpp:104-118`. */
export function convexPolygonDrawing({ points }: ConvexPolygonShape2DProperties): ShapeDrawing {
  return points.length < 3 ? [] : filledWithOutline(points);
}

/** `concave_polygon_shape_2d.cpp:64-75`: nothing for an odd count of points. */
export function concavePolygonDrawing({ segments }: ConcavePolygonShape2DProperties): ShapeDrawing {
  if (segments.length % 2 === 1) return [];
  return Array.from({ length: segments.length / 2 }, (_, i) =>
    lineCommand(segments[i * 2]!, segments[i * 2 + 1]!, CONCAVE_LINE_WIDTH)
  );
}

const BOUNDARY_FADE_HALF = 100;
const BOUNDARY_LINE_WIDTH = 3;

/** `world_boundary_shape_2d.cpp:88-127`: a line along the boundary, and an arrow along the normal. */
export function worldBoundaryDrawing({ normal, distance }: WorldBoundaryShape2DProperties): ShapeDrawing {
  const point = { x: distance * normal.x, y: distance * normal.y };
  const along = { x: normal.y, y: -normal.x };
  const at = (offset: number) => ({ x: point.x - along.x * offset, y: point.y - along.y * offset });
  const boundary: ShapeCommand = {
    kind: 'stroke',
    points: [
      at(BOUNDARY_FADE_HALF),
      at(WORLD_BOUNDARY_SHAPE_2D_SOLID_HALF_LENGTH),
      at(-WORLD_BOUNDARY_SHAPE_2D_SOLID_HALF_LENGTH),
      at(-BOUNDARY_FADE_HALF),
    ],
    width: BOUNDARY_LINE_WIDTH,
    roles: ['clear', 'shape', 'shape', 'clear'],
  };

  const toWorld = rotation(Math.atan2(normal.y, normal.x));
  const arrowFrom = distance + BOUNDARY_LINE_WIDTH / 2;
  const arrowPoints = [
    { x: arrowFrom, y: -2.5 },
    { x: distance + 20, y: -2.5 },
    { x: distance + 20, y: -10 },
    { x: distance + 40, y: 0 },
    { x: distance + 20, y: 10 },
    { x: distance + 20, y: 2.5 },
    { x: arrowFrom, y: 2.5 },
  ].map((p) => transform2DXform(toWorld, p));
  const arrow: ShapeCommand = {
    kind: 'stroke',
    points: arrowPoints,
    width: BOUNDARY_LINE_WIDTH / 2,
    roles: arrowPoints.map(() => 'inverted'),
  };
  return [boundary, arrow];
}

const MAX_ARROW_SIZE = 6;
const ARROW_LINE_WIDTH = 1.4;

// ray_cast_2d.cpp:236, shape_cast_2d.cpp:247, separation_ray_shape_2d.cpp:44
/**
 * A line from the origin that stops where the arrow head at `target` begins.
 *
 * @canonical The arrow of a ray, a cast and a separation ray
 */
export function arrowDrawing(target: Vector2): ShapeDrawing {
  const reach = vector2Length(target);
  const hasLine = reach >= ARROW_LINE_WIDTH;
  const headSize = hasLine ? clamp((reach * 2) / 3, ARROW_LINE_WIDTH, MAX_ARROW_SIZE) : reach;

  // `xf.translate_local` moves the origin along the rotated x axis.
  const angle = Math.atan2(target.y, target.x);
  const headOrigin = transform2DBasisXform(rotation(angle), { x: hasLine ? reach - headSize : 0, y: 0 });
  const toWorld = rotation(angle, headOrigin);
  const head: ShapeCommand = {
    kind: 'fill',
    points: [
      { x: headSize, y: 0 },
      { x: 0, y: 0.5 * headSize },
      { x: 0, y: -0.5 * headSize },
    ].map((p) => transform2DXform(toWorld, p)),
    role: 'shape',
  };
  if (!hasLine) return [head];
  const lineEnd = vector2Sub(target, vector2Scaled(normalizedVector2(target), headSize));
  return [lineCommand(ORIGIN, lineEnd, ARROW_LINE_WIDTH), head];
}

export function separationRayDrawing({ length }: SeparationRayShape2DProperties): ShapeDrawing {
  return arrowDrawing({ x: 0, y: length });
}
