import { storedReal } from '../../../godot/math/real';
import { rect2FromCornersInto, rect2Grow, ZERO_RECT, type Rect2 } from '../../../godot/math/rect2';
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
import type { SeparationRayShape2DProperties } from '../separationrayshape2d/types';
import type { WorldBoundaryShape2DProperties } from '../worldboundaryshape2d/types';

type Line = readonly [from: Vector2, to: Vector2];

/** The boundary line, and the arrow along the normal. */
// world_boundary_shape_2d.cpp:37, :129
export function worldBoundaryLines(boundary: WorldBoundaryShape2DProperties): [Line, Line] {
  const normal = { x: storedReal(boundary.normal.x), y: storedReal(boundary.normal.y) };
  const centre = vector2Scaled(normal, storedReal(boundary.distance));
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

/** Grows point by point, as each `Rect2::expand_to` rounds the size again. */
// rect2.h:254
export function boundsOf([first, ...others]: readonly Vector2[]): Rect2 {
  if (!first) return ZERO_RECT;
  const bounds: Rect2 = { x: storedReal(first.x), y: storedReal(first.y), w: 0, h: 0 };
  for (const { x, y } of others) {
    rect2FromCornersInto(
      bounds,
      Math.min(bounds.x, storedReal(x)),
      Math.min(bounds.y, storedReal(y)),
      Math.max(storedReal(bounds.x + bounds.w), storedReal(x)),
      Math.max(storedReal(bounds.y + bounds.h), storedReal(y))
    );
  }
  return bounds;
}

// separation_ray_shape_2d.cpp:73
export function separationRayRect({ length }: SeparationRayShape2DProperties): Rect2 {
  const ray = boundsOf([
    { x: 0, y: 0 },
    { x: 0, y: length },
  ]);
  return storedRect(rect2Grow(ray, storedReal(SEPARATION_RAY_SHAPE_2D_RECT_GROW)));
}
