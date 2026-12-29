/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import { closestPointOnSegment, segmentIntersection, type GridPoint } from './gridGeometry.js';
import type { SweepEdge } from './sweepEdge.js';

/** A slope from which a step of one in y moves x too far to correct a point along y. */
const SHALLOW_SLOPE = 100;

/** The steps a crossing costs: it builds two objects and takes a place in a sort. */
const CROSSING_STEPS = 64;

/** Two edges that change places at a point. */
export interface Crossing {
  left: SweepEdge;
  right: SweepEdge;
  point: GridPoint;
}

/** The crossings of the edges between two scanlines, the largest y first. */
// clipper.engine.cpp:2389
export function crossingsBetween(leftmost: SweepEdge | null, bottomY: number, topY: number): Crossing[] {
  for (let edge = leftmost; edge; edge = edge.next) {
    spendGeometryWork(1);
    edge.previousSorted = edge.previous;
    edge.nextSorted = edge.next;
    edge.nextRun = edge.next;
    edge.currentX = edge.xAt(topY);
  }

  const crossings: Crossing[] = [];
  let first = leftmost;
  while (first?.nextRun) {
    let lastMerged: SweepEdge | null = null;
    let run: SweepEdge | null = first;
    while (run?.nextRun) {
      const following: SweepEdge | null = run.nextRun.nextRun;
      const merged = mergeRuns(run, run.nextRun, (left, right) =>
        crossings.push({ left, right, point: crossingPoint(left, right, bottomY, topY) })
      );
      merged.nextRun = following;
      if (lastMerged) lastMerged.nextRun = merged;
      else first = merged;
      lastMerged = merged;
      run = following;
    }
  }
  // Ties: `std::sort` leaves their order to the platform. This keeps the order of the merge.
  return crossings.sort((a, b) => b.point.y - a.point.y || a.point.x - b.point.x);
}

/** Merges two sorted runs that follow each other. Reports each pair of edges that changes places. */
function mergeRuns(
  leftRun: SweepEdge,
  rightRun: SweepEdge,
  onSwap: (left: SweepEdge, right: SweepEdge) => void
): SweepEdge {
  const end = rightRun.nextRun;
  let first = leftRun;
  let left: SweepEdge | null = leftRun;
  let right: SweepEdge | null = rightRun;
  while (left !== right && right && right !== end) {
    spendGeometryWork(1);
    if (right.currentX >= left!.currentX) {
      left = left!.nextSorted;
      continue;
    }
    for (let passed = right.previousSorted!; ; passed = passed.previousSorted!) {
      spendGeometryWork(CROSSING_STEPS);
      onSwap(passed, right);
      if (passed === left) break;
    }
    const moved: SweepEdge = right;
    right = moved.nextSorted;
    moveBefore(moved, left!);
    if (left === first) first = moved;
  }
  return first;
}

function moveBefore(edge: SweepEdge, target: SweepEdge): void {
  if (edge.nextSorted) edge.nextSorted.previousSorted = edge.previousSorted;
  edge.previousSorted!.nextSorted = edge.nextSorted;
  edge.previousSorted = target.previousSorted;
  if (edge.previousSorted) edge.previousSorted.nextSorted = edge;
  edge.nextSorted = target;
  target.previousSorted = edge;
}

/** Where two edges cross. A point past the scanlines moves to one, or to the shallow edge. */
// clipper.engine.cpp:2355
function crossingPoint(a: SweepEdge, b: SweepEdge, bottomY: number, topY: number): GridPoint {
  const point = segmentIntersection(a.bottom, a.top, b.bottom, b.top) ?? {
    x: a.currentX,
    y: topY,
  };
  if (point.y <= bottomY && point.y >= topY) return point;

  const slopeDifference = Math.abs(a.slope) - Math.abs(b.slope);
  const shallow = slopeDifference > 0 ? a : b;
  if (Math.abs(shallow.slope) > SHALLOW_SLOPE) {
    return closestPointOnSegment(point, shallow.bottom, shallow.top);
  }
  const y = point.y < topY ? topY : bottomY;
  return { x: (slopeDifference < 0 ? a : b).xAt(y), y };
}
