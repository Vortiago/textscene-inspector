import type { Plane } from '../math/plane.js';
import {
  normalizedVector3,
  vector3Add,
  vector3Cross,
  vector3Dot,
  vector3Scaled,
  vector3Sub,
  type Vector3,
} from '../math/vector.js';

/** Half the side of the drawn square (`world_boundary_shape_3d.cpp:45-48`). */
export const WORLD_BOUNDARY_SHAPE_3D_SQUARE_HALF_SIDE = 10;

/** The half length of the boundary line that fades out past it (`world_boundary_shape_2d.cpp:95-98`). */
export const WORLD_BOUNDARY_SHAPE_2D_SOLID_HALF_LENGTH = 60;

/** The half length of the boundary line in `get_rect` and a click. */
// world_boundary_shape_2d.cpp:40, :132
export const WORLD_BOUNDARY_SHAPE_2D_HALF_LENGTH = 100;

/** The length of the normal arrow in `get_rect` and a click. */
// world_boundary_shape_2d.cpp:48, :133
export const WORLD_BOUNDARY_SHAPE_2D_NORMAL_LENGTH = 30;

/** The cosine to the x axis above which a normal is too close to it to seed its perpendicular. */
const NEAR_X_AXIS = 0.99;

// plane.cpp:56-71
function anyPerpendicularNormal(normal: Vector3): Vector3 {
  const seed = Math.abs(normal.x) > NEAR_X_AXIS ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const along = vector3Dot([seed.x, seed.y, seed.z], [normal.x, normal.y, normal.z]);
  const perpendicular = vector3Sub(seed, vector3Scaled(normal, along));
  const [x, y, z] = normalizedVector3(perpendicular.x, perpendicular.y, perpendicular.z);
  return { x, y, z };
}

// world_boundary_shape_3d.cpp:36-49, :66-76
/** The corners of the drawn square, clockwise seen from the side the normal points to. */
export function worldBoundarySquare({ normal, d }: Plane): readonly Vector3[] {
  const first = anyPerpendicularNormal(normal);
  // A zero normal gives a zero second axis, so the square collapses to a line.
  const [x, y, z] = normalizedVector3(
    ...vector3Cross([normal.x, normal.y, normal.z], [first.x, first.y, first.z])
  );
  const second = { x, y, z };
  const centre = vector3Scaled(normal, d);
  const corner = (alongFirst: number, alongSecond: number) =>
    vector3Add(
      centre,
      vector3Add(
        vector3Scaled(first, alongFirst * WORLD_BOUNDARY_SHAPE_3D_SQUARE_HALF_SIDE),
        vector3Scaled(second, alongSecond * WORLD_BOUNDARY_SHAPE_3D_SQUARE_HALF_SIDE)
      )
    );
  return [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)];
}
