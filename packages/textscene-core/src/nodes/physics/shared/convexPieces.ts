import { perObject } from '@textscene/utils/perObject';
import { decomposeManyPolygonsInConvex } from '../../../godot/math/convexDecomposition';
import { GeometryWork } from '../../../godot/math/geometryWork';
import type { Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import { warnOnce } from '../../../utils/warnOnce';

type ConvexPieces = readonly (readonly Vector2[])[];

/** A few seconds of work, or about 500 stars of 200 points. */
const STEPS_AT_MOST = 2 ** 27;

const sceneWork = perObject(
  (_scene: object) => new GeometryWork({ oneRun: STEPS_AT_MOST, allRuns: STEPS_AT_MOST })
);

/** Written only by `convexPieces`. An entry goes with its polygon. */
const cutOf = perObject((_polygon: Float32Array): { pieces: ConvexPieces | null } => ({ pieces: null }));

/**
 * The pieces of `polygon`, or none, with a `refusal` warning, once `scene` has no work left.
 *
 * @canonical The convex pieces of a collision polygon
 */
export function convexPieces(polygon: Float32Array, scene: object, refusal: string): ConvexPieces {
  const cut = cutOf(polygon);
  cut.pieces ??= cutPieces(polygon, sceneWork(scene), refusal);
  return cut.pieces;
}

function cutPieces(polygon: Float32Array, work: GeometryWork, refusal: string): ConvexPieces {
  const points = vector2Elements(polygon);
  const pieces = work.tryRun(() => decomposeManyPolygonsInConvex([points], []));
  if (pieces) return pieces;
  const reason = `the scene has no time left to cut its ${points.length} points into convex pieces`;
  warnOnce(polygon, 'refused pieces', `${refusal}: ${reason}`);
  return [];
}
