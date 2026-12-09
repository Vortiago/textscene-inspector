/** A projection, column-major as Godot's `Projection::columns` and three's `Matrix4.elements`. */
export type Projection = ArrayLike<number>;

/** `columns[i][j]` of `projection`. */
export const projectionColumn = (projection: Projection, i: number, j: number): number =>
  projection[i * 4 + j]!;

/** `Projection::get_z_near` (`core/math/projection.cpp:411-416`). */
export function projectionZNear(projection: Projection): number {
  return (
    (projectionColumn(projection, 3, 3) + projectionColumn(projection, 3, 2)) /
    (projectionColumn(projection, 2, 3) + projectionColumn(projection, 2, 2))
  );
}

/** `Projection::get_z_far` (`core/math/projection.cpp:404-409`). */
export function projectionZFar(projection: Projection): number {
  return (
    (projectionColumn(projection, 3, 3) - projectionColumn(projection, 3, 2)) /
    (projectionColumn(projection, 2, 3) - projectionColumn(projection, 2, 2))
  );
}

/** `Projection::is_orthogonal` (`core/math/projection.cpp:873-877`). */
export const isOrthogonalProjection = (projection: Projection): boolean =>
  projectionColumn(projection, 2, 3) === 0;
