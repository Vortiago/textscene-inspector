/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import { isCollinear, roundHalfToEven, turnSign, type GridPoint } from './gridGeometry.js';
import type { BoundaryVertex } from './localMinima.js';
import type { Outline } from './outline.js';

/** An edge that the sweep crosses on its way from the largest y to the smallest. */
export class SweepEdge {
  bottom: GridPoint;
  top: GridPoint;
  topVertex: BoundaryVertex;
  currentX: number;
  /** The change of x for each y. The largest number, with a sign, for a horizontal edge. */
  slope: number;
  /** The larger winding number of the two sides, with a sign. */
  windCount = 0;
  /** The outline that the edge draws an end of. */
  outline: Outline | null = null;
  joinedTo: 'previous' | 'next' | null = null;
  /** The neighbours in the order of x at the current scanline. */
  previous: SweepEdge | null = null;
  next: SweepEdge | null = null;
  /** The neighbours in the order of x at the next scanline. */
  previousSorted: SweepEdge | null = null;
  nextSorted: SweepEdge | null = null;
  /** The first edge of the next sorted run, on the first edge of a run. */
  nextRun: SweepEdge | null = null;

  constructor(
    readonly minimum: BoundaryVertex,
    /** 1 where the polygon goes up along the edge. */
    readonly windDirection: 1 | -1,
    readonly isLeftBound: boolean
  ) {
    this.topVertex = windDirection > 0 ? minimum.next : minimum.previous;
    this.bottom = minimum.point;
    this.top = this.topVertex.point;
    this.currentX = this.bottom.x;
    this.slope = slopeOf(this.bottom, this.top);
  }

  isHorizontal(): boolean {
    return this.top.y === this.bottom.y;
  }

  isAtMaximum(): boolean {
    return this.topVertex.isLocalMaximum;
  }

  drawsFront(): boolean {
    return this.outline?.frontEdge === this;
  }

  // clipper.engine.cpp:127
  xAt(y: number): number {
    const { bottom, top } = this;
    if (y === top.y || top.x === bottom.x) return top.x;
    if (y === bottom.y) return bottom.x;
    return bottom.x + roundHalfToEven(this.slope * (y - bottom.y));
  }

  /** The corner that follows the top of the edge on its way up. */
  pointAfterTop(): GridPoint {
    return this.vertexAfterTop().point;
  }

  // clipper.engine.cpp:177
  private vertexAfterTop(): BoundaryVertex {
    return this.windDirection > 0 ? this.topVertex.next : this.topVertex.previous;
  }

  /** The corner before the bottom of the edge. On a new edge it is on the other side of the minimum. */
  // clipper.engine.cpp:187
  private pointBeforeBottom(): GridPoint {
    const { topVertex, windDirection } = this;
    return (windDirection > 0 ? topVertex.previous.previous : topVertex.next.next).point;
  }

  /** The maximum at the end of the horizontal run, or null where the run goes on up. */
  // clipper.engine.cpp:243
  maximumOfRun(): BoundaryVertex | null {
    const step = this.windDirection > 0 ? 'next' : 'previous';
    let vertex = this.topVertex;
    while (vertex[step].point.y === vertex.point.y) {
      spendGeometryWork(1);
      vertex = vertex[step];
    }
    return vertex.isLocalMaximum ? vertex : null;
  }

  /** Moves on to the next edge on the way up. Takes in the horizontal edges that go back. */
  // clipper.engine.cpp:1742
  advance(): void {
    this.bottom = this.top;
    this.currentX = this.bottom.x;
    this.moveTopOn();
    if (this.isHorizontal()) this.takeInSpikes();
    this.slope = slopeOf(this.bottom, this.top);
  }

  // clipper.engine.cpp:1719
  private takeInSpikes(): void {
    let after = this.pointAfterTop();
    while (after.y === this.top.y && after.x < this.top.x === this.bottom.x < this.top.x) {
      this.moveTopOn();
      if (this.isAtMaximum()) return;
      after = this.pointAfterTop();
    }
  }

  private moveTopOn(): void {
    this.topVertex = this.vertexAfterTop();
    this.top = this.topVertex.point;
  }

  /** Whether this edge, which starts at the current scanline, belongs to the right of `resident`. */
  // clipper.engine.cpp:1119
  isRightOf(resident: SweepEdge): boolean {
    if (this.currentX !== resident.currentX) return this.currentX > resident.currentX;

    const turn = turnSign(resident.top, this.bottom, this.top);
    if (turn !== 0) return turn < 0;

    if (!resident.isAtMaximum() && resident.top.y > this.top.y) {
      return turnSign(this.bottom, resident.top, resident.pointAfterTop()) <= 0;
    }
    if (!this.isAtMaximum() && this.top.y > resident.top.y) {
      return turnSign(this.bottom, this.top, this.pointAfterTop()) >= 0;
    }

    const { y } = this.bottom;
    const isResidentNew = resident.bottom.y === y && resident.minimum.point.y === y;
    if (!isResidentNew || resident.isLeftBound !== this.isLeftBound) return this.isLeftBound;

    const beforeResident = resident.pointBeforeBottom();
    if (isCollinear(beforeResident, resident.bottom, resident.top)) return true;
    const alternateTurn = turnSign(beforeResident, this.bottom, this.pointBeforeBottom());
    return alternateTurn > 0 === this.isLeftBound;
  }
}

/** The two edges that go up from the minimum, the left one first. */
// clipper.engine.cpp:1198
export function boundsFrom(minimum: BoundaryVertex): [left: SweepEdge, right: SweepEdge] {
  const isAscendingLeft =
    slopeOf(minimum.point, minimum.previous.point) < slopeOf(minimum.point, minimum.next.point);
  return [
    new SweepEdge(minimum, isAscendingLeft ? 1 : -1, true),
    new SweepEdge(minimum, isAscendingLeft ? -1 : 1, false),
  ];
}

// clipper.engine.cpp:116
function slopeOf(bottom: GridPoint, top: GridPoint): number {
  const dy = top.y - bottom.y;
  if (dy !== 0) return (top.x - bottom.x) / dy;
  return top.x > bottom.x ? -Number.MAX_VALUE : Number.MAX_VALUE;
}
