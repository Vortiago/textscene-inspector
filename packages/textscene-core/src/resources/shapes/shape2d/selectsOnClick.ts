import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import { closestPointToSegment, isPointInPolygon } from '../../../godot/math/geometry2d';
import { rect2Grow, rect2HasPoint } from '../../../godot/math/rect2';
import {
  vector2Add,
  vector2DistanceTo,
  vector2Length,
  vector2Orthogonal,
  vector2Scaled,
  vector2Sub,
  type Vector2,
} from '../../../godot/math/vector';
import { SEPARATION_RAY_SHAPE_2D_RECT_GROW } from '../../../godot/scene/separationRayShape';
import {
  WORLD_BOUNDARY_SHAPE_2D_PICK_HALF_LENGTH,
  WORLD_BOUNDARY_SHAPE_2D_PICK_NORMAL_LENGTH,
} from '../../../godot/scene/worldBoundaryShape';
import type { ResourceKind } from '../../reading';
import { decodeCapsuleShape2D } from '../capsuleshape2d/decode';
import { decodeCircleShape2D } from '../circleshape2d/decode';
import { decodeConcavePolygonShape2D } from '../concavepolygonshape2d/decode';
import { decodeConvexPolygonShape2D } from '../convexpolygonshape2d/decode';
import { decodeRectangleShape2D } from '../rectangleshape2d/decode';
import { decodeSegmentShape2D } from '../segmentshape2d/decode';
import { decodeSeparationRayShape2D } from '../separationrayshape2d/decode';
import { decodeWorldBoundaryShape2D } from '../worldboundaryshape2d/decode';
import { capsulePoints } from './outlines';

/** A Shape2D's `_edit_is_selected_on_click`, at a point local to the shape. */
export type ShapeHit = (local: Vector2, tolerance: number) => boolean;

type Properties = Record<string, string>;

const isNear = (local: Vector2, a: Vector2, b: Vector2, tolerance: number) =>
  vector2DistanceTo(local, closestPointToSegment(local, a, b)) < tolerance;

/** capsule_shape_2d.cpp:52-54. */
function capsuleHit(properties: Properties): ShapeHit {
  const { radius, height } = decodeCapsuleShape2D(properties);
  const outline = capsulePoints(radius, height);
  return (local) => isPointInPolygon(local, outline);
}

/** circle_shape_2d.cpp:36-38. */
function circleHit(properties: Properties): ShapeHit {
  const { radius } = decodeCircleShape2D(properties);
  return (local, tolerance) => vector2Length(local) < radius + tolerance;
}

/** concave_polygon_shape_2d.cpp:37-53: near any segment, none for an odd count. */
function concavePolygonHit(properties: Properties): ShapeHit {
  const { segments } = decodeConcavePolygonShape2D(properties);
  if (segments.length % 2 === 1) return () => false;
  return (local, tolerance) => {
    for (let i = 0; i < segments.length; i += 2) {
      if (isNear(local, segments[i]!, segments[i + 1]!, tolerance)) return true;
    }
    return false;
  };
}

/** convex_polygon_shape_2d.cpp:37-39. */
function convexPolygonHit(properties: Properties): ShapeHit {
  const { points } = decodeConvexPolygonShape2D(properties);
  return (local) => isPointInPolygon(local, points);
}

/** shape_2d.h:47 over rectangle_shape_2d.cpp:91-93. */
function rectangleHit(properties: Properties): ShapeHit {
  const { size } = decodeRectangleShape2D(properties);
  const rect = { x: -size.x * 0.5, y: -size.y * 0.5, w: size.x, h: size.y };
  return (local) => rect2HasPoint(rect, local.x, local.y);
}

/** segment_shape_2d.cpp:37-40. */
function segmentHit(properties: Properties): ShapeHit {
  const { a, b } = decodeSegmentShape2D(properties);
  return (local, tolerance) => isNear(local, a, b, tolerance);
}

/** shape_2d.h:47 over separation_ray_shape_2d.cpp:73-79. */
function separationRayHit(properties: Properties): ShapeHit {
  const { length } = decodeSeparationRayShape2D(properties);
  const bounds = { x: 0, y: Math.min(0, length), w: 0, h: Math.abs(length) };
  const rect = rect2Grow(bounds, SEPARATION_RAY_SHAPE_2D_RECT_GROW);
  return (local) => rect2HasPoint(rect, local.x, local.y);
}

/** world_boundary_shape_2d.cpp:37-54: near the flat line or the normal arrow. */
function worldBoundaryHit(properties: Properties): ShapeHit {
  const { normal, distance } = decodeWorldBoundaryShape2D(properties);
  const centre = { x: distance * normal.x, y: distance * normal.y };
  const along = vector2Scaled(vector2Orthogonal(normal), WORLD_BOUNDARY_SHAPE_2D_PICK_HALF_LENGTH);
  const lineA = vector2Sub(centre, along);
  const lineB = vector2Add(centre, along);
  const arrowTip = vector2Add(centre, vector2Scaled(normal, WORLD_BOUNDARY_SHAPE_2D_PICK_NORMAL_LENGTH));
  return (local, tolerance) =>
    isNear(local, lineA, lineB, tolerance) || isNear(local, centre, arrowTip, tolerance);
}

const HITS: Readonly<Record<string, (properties: Properties) => ShapeHit>> = {
  CapsuleShape2D: capsuleHit,
  CircleShape2D: circleHit,
  ConcavePolygonShape2D: concavePolygonHit,
  ConvexPolygonShape2D: convexPolygonHit,
  RectangleShape2D: rectangleHit,
  SegmentShape2D: segmentHit,
  SeparationRayShape2D: separationRayHit,
  WorldBoundaryShape2D: worldBoundaryHit,
};

/** The hit test of any Shape2D. A plugin's Shape2D class has no `get_rect` here, so it declines. */
export const SHAPE_2D_HIT: ResourceKind<ShapeHit> = {
  name: 'Shape2D',
  accepts: (type) => descendsFromClass(type, 'Shape2D'),
  decode: ({ type, properties }) => HITS[type]?.(properties) ?? null,
};
