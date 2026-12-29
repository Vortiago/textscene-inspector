/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import type { Vector2 } from '../vector.js';

/** A point in whole 1/128 px. */
export type GridPoint = Readonly<Vector2>;

export const isSamePoint = (a: GridPoint, b: GridPoint): boolean => a.x === b.x && a.y === b.y;

/** C's `nearbyint`. */
export function roundHalfToEven(value: number): number {
  const rounded = Math.round(value);
  const isTieToOdd = rounded - value === 0.5 && rounded % 2 !== 0;
  // The sum turns -0 into 0, as an integer has no sign on zero.
  return (isTieToOdd ? rounded - 1 : rounded) + 0;
}

// clipper.core.h:813
function cross(a: GridPoint, b: GridPoint, c: GridPoint): number {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/** Positive for a turn at `b` from the x axis towards the y axis. */
// clipper.core.h:757
export function turnSign(a: GridPoint, b: GridPoint, c: GridPoint): number {
  return Math.sign(cross(a, b, c));
}

// clipper.core.h:800
export function isCollinear(a: GridPoint, shared: GridPoint, b: GridPoint): boolean {
  return cross(a, shared, b) === 0;
}

// clipper.core.h:825
export function isSpike(before: GridPoint, tip: GridPoint, after: GridPoint): boolean {
  return (tip.x - before.x) * (after.x - tip.x) + (tip.y - before.y) * (after.y - tip.y) < 0;
}

/** Zero for a line of no length. */
// clipper.core.h:843
export function squaredDistanceFromLine(point: GridPoint, start: GridPoint, end: GridPoint): number {
  const a = point.x - start.x;
  const b = point.y - start.y;
  const c = end.x - start.x;
  const d = end.y - start.y;
  if (c === 0 && d === 0) return 0;
  return (a * d - c * b) ** 2 / (c * c + d * d);
}

/** Where the first segment meets the line of the second, cut towards zero. Null for parallel segments. */
// clipper.core.h:955
export function segmentIntersection(
  start: GridPoint,
  end: GridPoint,
  otherStart: GridPoint,
  otherEnd: GridPoint
): GridPoint | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const otherDx = otherEnd.x - otherStart.x;
  const otherDy = otherEnd.y - otherStart.y;
  const determinant = dy * otherDx - otherDy * dx;
  if (determinant === 0) return null;
  const t = ((start.x - otherStart.x) * otherDy - (start.y - otherStart.y) * otherDx) / determinant;
  if (t <= 0) return start;
  if (t >= 1) return end;
  return { x: Math.trunc(start.x + t * dx) + 0, y: Math.trunc(start.y + t * dy) + 0 };
}

/** Whether the segments cross at a point inside both. */
// clipper.core.h:1006
export function segmentsCross(a: GridPoint, b: GridPoint, c: GridPoint, d: GridPoint): boolean {
  return turnSign(a, c, d) * turnSign(b, c, d) < 0 && turnSign(c, a, b) * turnSign(d, a, b) < 0;
}

// clipper.core.h:1028
export function closestPointOnSegment(point: GridPoint, start: GridPoint, end: GridPoint): GridPoint {
  if (isSamePoint(start, end)) return start;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const along = ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy);
  const t = Math.min(Math.max(along, 0), 1);
  return { x: start.x + roundHalfToEven(t * dx), y: start.y + roundHalfToEven(t * dy) };
}
