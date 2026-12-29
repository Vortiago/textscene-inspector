import { signedPolygonArea } from './polygonArea.js';
import { convexPartition, type PartitionPolygon } from './polypartition.js';
import type { Vector2 } from './vector.js';

type Polygon = readonly Vector2[];

/** The convex pieces of the outlines less the holes, or none where the partition fails. */
// core/math/geometry_2d.cpp:76
export function decomposeManyPolygonsInConvex(
  outlines: readonly Polygon[],
  holes: readonly Polygon[]
): Polygon[] {
  return convexPartition([...outlines.map(counterClockwise), ...holes.map(clockwiseHole)]) ?? [];
}

const counterClockwise = (points: Polygon): PartitionPolygon => ({
  points: signedPolygonArea(points) < 0 ? [...points].reverse() : points,
  isHole: false,
});

const clockwiseHole = (points: Polygon): PartitionPolygon => ({
  points: signedPolygonArea(points) > 0 ? [...points].reverse() : points,
  isHole: true,
});
