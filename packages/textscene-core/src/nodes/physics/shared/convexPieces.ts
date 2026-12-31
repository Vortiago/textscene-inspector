import { perObject } from '@textscene/utils/perObject';
import { decomposeManyPolygonsInConvex } from '../../../godot/math/convexDecomposition';
import { GeometryWork } from '../../../godot/math/geometryWork';
import type { Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import { warnOnce } from '../../../utils/warnOnce';

/** About a second of work. */
const STEPS_AT_MOST = 2 ** 27;

const heldPieces = perObject((polygon: Float32Array) => {
  const work = new GeometryWork({ oneRun: STEPS_AT_MOST, allRuns: STEPS_AT_MOST });
  return work.tryRun(() => decomposeManyPolygonsInConvex([vector2Elements(polygon)], []));
});

/**
 * The convex pieces of `polygon`, or none, with a `refusal` warning, where they take too long to find.
 *
 * @canonical The convex pieces of a collision polygon
 */
export function convexPieces(polygon: Float32Array, refusal: string): readonly (readonly Vector2[])[] {
  const pieces = heldPieces(polygon);
  if (pieces) return pieces;
  const reason = `the convex pieces of ${vector2Elements(polygon).length} points take too long to find`;
  warnOnce(polygon, 'refused pieces', `${refusal}: ${reason}`);
  return [];
}
