import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import { rect2Grow, ZERO_RECT, type Rect2 } from '../../../godot/math/rect2';
import {
  vector2Add,
  vector2Orthogonal,
  vector2Scaled,
  vector2Sub,
  type Vector2,
} from '../../../godot/math/vector';
import { SEPARATION_RAY_SHAPE_2D_RECT_GROW } from '../../../godot/scene/separationRayShape';
import {
  WORLD_BOUNDARY_SHAPE_2D_HALF_LENGTH,
  WORLD_BOUNDARY_SHAPE_2D_NORMAL_LENGTH,
} from '../../../godot/scene/worldBoundaryShape';
import type { ResourceKind } from '../../reading';
import { decodeCapsuleShape2D } from '../capsuleshape2d/decode';
import { decodeCircleShape2D } from '../circleshape2d/decode';
import { decodeConcavePolygonShape2D } from '../concavepolygonshape2d/decode';
import { decodeConvexPolygonShape2D } from '../convexpolygonshape2d/decode';
import { decodeRectangleShape2D } from '../rectangleshape2d/decode';
import { decodeSegmentShape2D } from '../segmentshape2d/decode';
import { decodeSeparationRayShape2D } from '../separationrayshape2d/decode';
import type { SeparationRayShape2DProperties } from '../separationrayshape2d/types';
import { decodeWorldBoundaryShape2D } from '../worldboundaryshape2d/decode';
import type { WorldBoundaryShape2DProperties } from '../worldboundaryshape2d/types';

type Properties = Readonly<Record<string, string>>;

type Line = readonly [from: Vector2, to: Vector2];

/** The boundary line, and the arrow along the normal. */
// world_boundary_shape_2d.cpp:37, :129
export function worldBoundaryLines({ normal, distance }: WorldBoundaryShape2DProperties): [Line, Line] {
  const centre = vector2Scaled(normal, distance);
  const along = vector2Scaled(vector2Orthogonal(normal), WORLD_BOUNDARY_SHAPE_2D_HALF_LENGTH);
  const arrowTip = vector2Add(centre, vector2Scaled(normal, WORLD_BOUNDARY_SHAPE_2D_NORMAL_LENGTH));
  return [
    [vector2Sub(centre, along), vector2Add(centre, along)],
    [centre, arrowTip],
  ];
}

export function centredRect({ x: w, y: h }: Vector2): Rect2 {
  return { x: -w / 2, y: -h / 2, w, h };
}

function boundsOf(points: readonly Vector2[]): Rect2 {
  if (points.length === 0) return ZERO_RECT;
  const min = { ...points[0]! };
  const max = { ...points[0]! };
  for (const { x, y } of points) {
    min.x = Math.min(min.x, x);
    min.y = Math.min(min.y, y);
    max.x = Math.max(max.x, x);
    max.y = Math.max(max.y, y);
  }
  return { ...min, w: max.x - min.x, h: max.y - min.y };
}

// separation_ray_shape_2d.cpp:73
export function separationRayRect({ length }: SeparationRayShape2DProperties): Rect2 {
  return rect2Grow(
    boundsOf([
      { x: 0, y: 0 },
      { x: 0, y: length },
    ]),
    SEPARATION_RAY_SHAPE_2D_RECT_GROW
  );
}

const RECTS: Readonly<Record<string, (properties: Properties) => Rect2>> = {
  RectangleShape2D: (properties) => centredRect(decodeRectangleShape2D(properties).size),
  CircleShape2D: (properties) => {
    const { radius } = decodeCircleShape2D(properties);
    return centredRect({ x: radius * 2, y: radius * 2 });
  },
  CapsuleShape2D: (properties) => {
    const { radius, height } = decodeCapsuleShape2D(properties);
    return centredRect({ x: radius * 2, y: height });
  },
  SegmentShape2D: (properties) => {
    const { a, b } = decodeSegmentShape2D(properties);
    return boundsOf([a, b]);
  },
  ConvexPolygonShape2D: (properties) => boundsOf(decodeConvexPolygonShape2D(properties).points),
  ConcavePolygonShape2D: (properties) => boundsOf(decodeConcavePolygonShape2D(properties).segments),
  WorldBoundaryShape2D: (properties) =>
    boundsOf(worldBoundaryLines(decodeWorldBoundaryShape2D(properties)).flat()),
  SeparationRayShape2D: (properties) => separationRayRect(decodeSeparationRayShape2D(properties)),
};

/** The `get_rect` of any Shape2D. A Shape2D class of a plugin has none here. */
export const SHAPE_2D_RECT: ResourceKind<Rect2> = {
  name: 'Shape2D',
  accepts: (type) => descendsFromClass(type, 'Shape2D'),
  decode: ({ type, properties }) => RECTS[type]?.(properties) ?? null,
};
