/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import { vector2Equals } from '../vector.js';
import { isCollinear, isSpike, segmentIntersection, segmentsCross, type GridPoint } from './gridGeometry.js';
import type { OutlinePoint } from './outline.js';

/** In square grid units. A ring that crosses itself, and a loop cut off it, drop out below these. */
const MIN_RING_AREA = 2;
const MIN_LOOP_AREA = 0.5;

/** Corners closer than this in x and y make a triangle too thin to keep. */
const NEAR_GRID_UNITS = 2;

/** The rings as paths with no spike and no self-crossing. A loop cut off a ring follows the last ring. */
// clipper.engine.cpp:3101
export function cleanPaths(rings: readonly OutlinePoint[]): GridPoint[][] {
  const pending = [...rings];
  const paths: GridPoint[][] = [];
  // Cutting a loop off appends it to `pending`, so the round reaches it too.
  for (const ring of pending) {
    const spikeless = withoutSpikes(ring);
    const uncrossed = spikeless && withoutCrossings(spikeless, pending);
    const path = uncrossed && pathOf(uncrossed);
    if (path) paths.push(path);
  }
  return paths;
}

// clipper.engine.cpp:1525
function withoutSpikes(ring: OutlinePoint): OutlinePoint | null {
  if (!hasArea(ring)) return null;
  let start = ring;
  let at = ring;
  let roundStart: OutlinePoint | null = null;
  while (at !== roundStart) {
    spendGeometryWork(1);
    if (!isRedundant(at)) {
      roundStart ??= at;
      at = at.next;
      continue;
    }
    if (at === start) start = at.previous;
    at.previous.linkTo(at.next);
    at = at.next;
    if (!hasArea(at)) return null;
    roundStart = null;
  }
  return start;
}

function isRedundant({ previous, point, next }: OutlinePoint): boolean {
  return (
    isCollinear(previous.point, point, next.point) &&
    (vector2Equals(point, previous.point) ||
      vector2Equals(point, next.point) ||
      isSpike(previous.point, point, next.point))
  );
}

// clipper.engine.cpp:1646
function withoutCrossings(ring: OutlinePoint, cutLoops: OutlinePoint[]): OutlinePoint | null {
  let start = ring;
  let at = ring;
  let roundEnd: OutlinePoint | null = null;
  while (at !== roundEnd && !isTriangle(start)) {
    spendGeometryWork(1);
    const { previous, next } = at;
    const beyond = next.next;
    roundEnd = start;
    if (!segmentsCross(previous.point, at.point, next.point, beyond.point)) {
      at = next;
    } else if (segmentsCross(previous.point, at.point, beyond.point, beyond.next.point)) {
      at.insertBefore(beyond.point);
    } else {
      const ringArea = areaOf(previous);
      if (Math.abs(ringArea) < MIN_RING_AREA) return null;
      const loop = cutLoopAt(at, ringArea);
      if (loop) cutLoops.push(loop);
      start = at = previous;
      roundEnd = null;
    }
  }
  return start;
}

/** Cuts `at` and the next point off the ring where their neighbours cross. Null for a loop to drop. */
// clipper.engine.cpp:1562
function cutLoopAt(at: OutlinePoint, ringArea: number): OutlinePoint | null {
  const { previous, next } = at;
  const beyond = next.next;
  const crossing = segmentIntersection(previous.point, at.point, next.point, beyond.point)!;

  previous.linkTo(beyond);
  if (!vector2Equals(crossing, previous.point) && !vector2Equals(crossing, beyond.point)) {
    previous.insertAfter(crossing);
  }

  const doubleLoopArea = doubleTriangleArea(crossing, at.point, next.point);
  const isKept =
    Math.abs(doubleLoopArea) >= 2 * MIN_LOOP_AREA &&
    (Math.abs(doubleLoopArea) > Math.abs(ringArea) || doubleLoopArea > 0 === ringArea > 0);
  if (!isKept) return null;
  next.linkTo(at);
  return next.insertAfter(crossing);
}

/** The corners from the one after `start`, or null for a path of no area. */
// clipper.engine.cpp:3055
function pathOf(start: OutlinePoint): GridPoint[] | null {
  if (start.next === start.previous) return null;
  const first = start.next;
  const path = [first.point];
  for (let at = first.next; at !== first; at = at.next) {
    if (!vector2Equals(at.point, path[path.length - 1]!)) path.push(at.point);
  }
  return path.length === 3 && isTinyTriangle(first) ? null : path;
}

// clipper.engine.cpp:449
function hasArea(ring: OutlinePoint): boolean {
  return ring.next !== ring.previous && !isTinyTriangle(ring);
}

const isTriangle = (ring: OutlinePoint): boolean => ring.previous === ring.next.next;

// clipper.engine.cpp:441
function isTinyTriangle(ring: OutlinePoint): boolean {
  const { point, previous, next } = ring;
  return (
    isTriangle(ring) &&
    (isNear(previous.point, next.point) || isNear(point, next.point) || isNear(point, previous.point))
  );
}

const isNear = (a: GridPoint, b: GridPoint): boolean =>
  Math.abs(a.x - b.x) < NEAR_GRID_UNITS && Math.abs(a.y - b.y) < NEAR_GRID_UNITS;

// clipper.engine.cpp:366
function areaOf(ring: OutlinePoint): number {
  let doubleArea = 0;
  let at = ring;
  do {
    spendGeometryWork(1);
    const { point, previous } = at;
    doubleArea += (previous.point.y + point.y) * (previous.point.x - point.x);
    at = at.next;
  } while (at !== ring);
  return doubleArea / 2;
}

// clipper.engine.cpp:380
function doubleTriangleArea(a: GridPoint, b: GridPoint, c: GridPoint): number {
  return (c.y + a.y) * (c.x - a.x) + (a.y + b.y) * (a.x - b.x) + (b.y + c.y) * (b.x - c.x);
}
