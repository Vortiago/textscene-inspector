import { decomposeManyPolygonsInConvex } from '../../../godot/math/convexDecomposition';
import { GeometryWork } from '../../../godot/math/geometryWork';
import type { Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import { warnOnce } from '../../../utils/warnOnce';

/** About a second of work. */
const STEPS_AT_MOST = 2 ** 27;

/**
 * The convex pieces of `polygon`, or none, with a `refusal` warning, where they take too long to find.
 *
 * @canonical The convex pieces of a collision polygon
 */
export function convexPieces(polygon: Float32Array, refusal: string): readonly (readonly Vector2[])[] {
  const points = vector2Elements(polygon);
  const work = new GeometryWork({ oneRun: STEPS_AT_MOST, allRuns: STEPS_AT_MOST });
  const pieces = work.tryRun(() => decomposeManyPolygonsInConvex([points], []));
  if (pieces) return pieces;
  const reason = `the convex pieces of ${points.length} points take too long to find`;
  warnOnce(polygon, 'refused pieces', `${refusal}: ${reason}`);
  return [];
}
