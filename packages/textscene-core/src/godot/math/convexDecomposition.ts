import { convexPartition, type PartitionPolygon } from './polypartition.js';
import { vector2Cross, type Vector2 } from './vector.js';

type Polygon = readonly Vector2[];

/** The convex pieces of the outlines less the holes, or none where the partition fails. */
// core/math/geometry_2d.cpp:76
export function decomposeManyPolygonsInConvex(
  outlines: readonly Polygon[],
  holes: readonly Polygon[]
): Polygon[] {
  return convexPartition([...outlines.map(counterClockwise), ...holes.map(clockwiseHole)]) ?? [];
}

/** Twice the signed area. Each term is float32, which decides the sign of a sliver. */
// polypartition.cpp:88
const doubledArea = (points: Polygon): number =>
  points.reduce((sum, point, i) => sum + vector2Cross(point, points[(i + 1) % points.length]!), 0);

const counterClockwise = (points: Polygon): PartitionPolygon => ({
  points: doubledArea(points) < 0 ? [...points].reverse() : points,
  isHole: false,
});

const clockwiseHole = (points: Polygon): PartitionPolygon => ({
  points: doubledArea(points) > 0 ? [...points].reverse() : points,
  isHole: true,
});
