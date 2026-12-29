import { storedReal } from '../../../godot/math/real';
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
import { pointBounds } from '../../../r3f/editRect/pointBounds';
import type { SeparationRayShape2DProperties } from '../separationrayshape2d/types';
import type { WorldBoundaryShape2DProperties } from '../worldboundaryshape2d/types';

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
  return storedRect({ x: -w / 2, y: -h / 2, w, h });
}

function storedRect({ x, y, w, h }: Rect2): Rect2 {
  return { x: storedReal(x), y: storedReal(y), w: storedReal(w), h: storedReal(h) };
}

export function boundsOf(points: readonly Vector2[]): Rect2 {
  return pointBounds(points.flatMap(({ x, y }) => [x, y])) ?? ZERO_RECT;
}

// separation_ray_shape_2d.cpp:73
export function separationRayRect({ length }: SeparationRayShape2DProperties): Rect2 {
  const ray = boundsOf([
    { x: 0, y: 0 },
    { x: 0, y: length },
  ]);
  return storedRect(rect2Grow(ray, SEPARATION_RAY_SHAPE_2D_RECT_GROW));
}
