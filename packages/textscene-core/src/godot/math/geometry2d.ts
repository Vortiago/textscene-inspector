import { CMP_EPSILON, isEqualApprox } from './math';
import { storedReal as f } from './real';
import {
  vector2Add,
  vector2Cross,
  vector2DistanceTo,
  vector2Dot,
  vector2IsEqualApprox,
  vector2LengthSquared,
  vector2Scaled,
  vector2Sub,
  type Vector2,
} from './vector';

/**
 * Where segment A crosses segment B, or null for a miss, parallels or a zero-length A (geometry_2d.h:188).
 *
 * @canonical Where two 2D segments cross
 */
export function segmentIntersection(
  fromA: Vector2,
  toA: Vector2,
  fromB: Vector2,
  toB: Vector2
): Vector2 | null {
  const b = vector2Sub(toA, fromA);
  const lengthSq = vector2Dot(b, b);
  if (lengthSq <= 0) return null;

  const unit = { x: f(b.x / lengthSq), y: f(b.y / lengthSq) };
  const c = inSegmentFrame(vector2Sub(fromB, fromA), unit);
  const d = inSegmentFrame(vector2Sub(toB, fromA), unit);

  // B misses A when both its ends lie on one side of A's line.
  if ((c.y < -CMP_EPSILON && d.y < -CMP_EPSILON) || (c.y > CMP_EPSILON && d.y > CMP_EPSILON)) return null;
  if (isEqualApprox(c.y, d.y)) return null;

  const position = f(d.x + f(f(f(c.x - d.x) * d.y) / f(d.y - c.y)));
  if (position < 0 || position > 1) return null;
  return vector2Add(fromA, vector2Scaled(b, position));
}

/** `point` with A's direction as the X axis and A's length as the unit. */
function inSegmentFrame(point: Vector2, unit: Vector2): Vector2 {
  return { x: vector2Dot(point, unit), y: vector2Cross(unit, point) };
}

/**
 * `Geometry2D::get_closest_point_to_segment` (`core/math/geometry_2d.h:108-125`).
 *
 * @canonical The point of a 2D segment closest to a point
 */
export function closestPointToSegment(point: Vector2, a: Vector2, b: Vector2): Vector2 {
  const n = vector2Sub(b, a);
  const lengthSq = vector2LengthSquared(n);
  if (lengthSq < 1e-20) return a;
  const d = f(vector2Dot(n, vector2Sub(point, a)) / lengthSq);
  if (d <= 0) return a;
  if (d >= 1) return b;
  return vector2Add(a, vector2Scaled(n, d));
}

// `Vector2(1.221313, 1.512312)` (`core/math/geometry_2d.h:397`).
const RAY_STRETCH = { x: 1.221313, y: 1.512312 };

/**
 * Whether a point is inside the polygon or on its edge, by crossings of a ray (geometry_2d.h:382).
 *
 * @canonical Whether a 2D point lies inside a polygon
 */
export function isPointInPolygon(point: Vector2, polygon: readonly Vector2[]): boolean {
  if (polygon.length < 3) return false;
  let max = { x: -1e20, y: -1e20 };
  let min = { x: 1e20, y: 1e20 };
  for (const p of polygon) {
    max = { x: Math.max(max.x, p.x), y: Math.max(max.y, p.y) };
    min = { x: Math.min(min.x, p.x), y: Math.min(min.y, p.y) };
  }
  const span = vector2Sub(max, min);
  const away = vector2Add(max, { x: f(span.x * RAY_STRETCH.x), y: f(span.y * RAY_STRETCH.y) });
  let crossings = 0;
  for (let i = 0; i < polygon.length; i++) {
    const crossing = segmentIntersection(polygon[i]!, polygon[(i + 1) % polygon.length]!, point, away);
    if (!crossing) continue;
    crossings++;
    if (vector2IsEqualApprox(crossing, point)) return true;
  }
  return (crossings & 1) === 1;
}

/**
 * Whether `point` lies within `distance` of the segment from `a` to `b` (`line_2d.cpp:61-62`).
 *
 * @canonical Whether a point is within a distance of a segment, the bound included
 */
export function isNearSegment(point: Vector2, a: Vector2, b: Vector2, distance: number): boolean {
  return vector2DistanceTo(point, closestPointToSegment(point, a, b)) <= distance;
}

// geometry_2d.h:436-462
/**
 * The corners of the hull of `points`, counter-clockwise from the leftmost and closed on it.
 *
 * @canonical The convex hull of 2D points
 */
export function convexHull<P extends Vector2>(points: readonly P[]): P[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  return [...hullChain(sorted), ...hullChain(sorted.reverse()).slice(1)];
}

/** The corners from the first point to the last with every other point on the left. */
function hullChain<P extends Vector2>(points: readonly P[]): P[] {
  const chain: P[] = [];
  for (const point of points) {
    while (chain.length >= 2 && !isLeftTurn(chain.at(-2)!, chain.at(-1)!, point)) chain.pop();
    chain.push(point);
  }
  return chain;
}

function isLeftTurn(from: Vector2, corner: Vector2, to: Vector2): boolean {
  return vector2Cross(vector2Sub(corner, from), vector2Sub(to, from)) > 0;
}
