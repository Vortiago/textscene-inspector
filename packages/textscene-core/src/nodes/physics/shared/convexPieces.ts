import { perObject } from '@textscene/utils/perObject';
import { decomposeManyPolygonsInConvex } from '../../../godot/math/convexDecomposition';
import { GeometryWork } from '../../../godot/math/geometryWork';
import type { Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import { warnOnce } from '../../../utils/warnOnce';

type ConvexPieces = readonly (readonly Vector2[])[];

/** One to five seconds of work, by the kind of polygon. */
const SCENE_STEPS_AT_MOST = 2 ** 27;

/** Twice a star of 1000 points, so that one polygon leaves the others work. */
const POLYGON_STEPS_AT_MOST = 2 ** 25;

const cutterOf = perObject((_scene: object) => new SceneCutter());

/** Written only by `convexPieces`. It holds no refusal, which belongs to one scene. */
const cutOf = perObject((_polygon: Float32Array): { pieces: ConvexPieces | null } => ({ pieces: null }));

/**
 * The pieces of `polygon`, or none, with a `refusal` warning, past the work limits of `scene`.
 *
 * @canonical The convex pieces of a collision polygon
 */
export function convexPieces(polygon: Float32Array, scene: object, refusal: string): ConvexPieces {
  if (polygon.length < 6) return [];
  const cut = cutOf(polygon);
  cut.pieces ??= cutterOf(scene).piecesOf(polygon);
  if (cut.pieces) return cut.pieces;
  const reason = `cutting its ${polygon.length / 2} points into convex pieces passes a work limit`;
  warnOnce(polygon, 'refused pieces', `${refusal}: ${reason}`);
  return [];
}

/** Cuts the polygons of one scene against one budget. */
class SceneCutter {
  private readonly work = new GeometryWork({ oneRun: POLYGON_STEPS_AT_MOST, allRuns: SCENE_STEPS_AT_MOST });

  /** By the text of the points: a write to a node parses an equal polygon again. */
  private readonly held = new Map<string, ConvexPieces | null>();

  piecesOf(polygon: Float32Array): ConvexPieces | null {
    const key = polygon.join();
    let pieces = this.held.get(key);
    if (pieces === undefined) {
      pieces = this.work.tryRun(() => decomposeManyPolygonsInConvex([vector2Elements(polygon)], []));
      this.held.set(key, pieces);
    }
    return pieces;
  }
}
