/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import { cleanPaths } from './cleanPaths.js';
import { crossingsBetween, type Crossing } from './crossings.js';
import { isCollinear, squaredDistanceFromLine, type GridPoint } from './gridGeometry.js';
import { HorizontalJoins } from './horizontalJoins.js';
import { localMinima, type BoundaryVertex } from './localMinima.js';
import { OutlineDrawing } from './outlineDrawing.js';
import { boundsFrom, type SweepEdge } from './sweepEdge.js';

/** How far an edge may be from a point to join there, squared, in grid units. Clipper2 differs by side. */
const MAX_SQUARED_JOIN_DISTANCE = { toPrevious: 0.25, toNext: 0.35 };

/** Nearer than this many grid rows to an edge's top, a join is trivial if an edge starts below the point. */
const TRIVIAL_JOIN_ROWS = 2;

/** An insertion moves the later scanlines in memory at once, so a step moves many. */
const ENTRIES_MOVED_PER_STEP = 64;

/** The outlines around every area that the polygons wind round, with holes the other way. */
export function unionNonZero(polygons: readonly (readonly GridPoint[])[]): GridPoint[][] {
  return new UnionSweep(polygons).run();
}

class UnionSweep {
  private readonly minima: BoundaryVertex[];
  private nextMinimum = 0;
  /** The y values where an edge starts or ends, the smallest first. */
  private readonly scanlines: number[] = [];
  private leftmost: SweepEdge | null = null;
  /** The horizontal edges that the sweep has yet to follow. */
  private readonly horizontals: SweepEdge[] = [];
  private readonly drawing = new OutlineDrawing();
  private readonly joins = new HorizontalJoins();

  constructor(polygons: readonly (readonly GridPoint[])[]) {
    this.minima = localMinima(polygons);
    for (const minimum of this.minima) this.addScanline(minimum.point.y);
  }

  // clipper.engine.cpp:2129
  run(): GridPoint[][] {
    let y = this.scanlines.pop();
    while (y !== undefined && !this.drawing.hasFailed) {
      this.insertMinimaAt(y);
      this.followHorizontals();
      this.joins.matchSegments();
      const nextY = this.scanlines.pop();
      if (nextY !== undefined) {
        this.crossEdgesBetween(y, nextY);
        this.finishTopsAt(nextY);
        this.followHorizontals();
      }
      y = nextY;
    }
    if (this.drawing.hasFailed) return [];
    this.joins.apply(this.drawing);
    return cleanPaths(this.drawing.outlines.flatMap(({ start }) => start ?? []));
  }

  private addScanline(y: number): void {
    let low = 0;
    let high = this.scanlines.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.scanlines[middle]! < y) low = middle + 1;
      else high = middle;
    }
    if (this.scanlines[low] === y) return;
    spendGeometryWork(1 + this.scanlines.length / ENTRIES_MOVED_PER_STEP);
    this.scanlines.splice(low, 0, y);
  }

  // clipper.engine.cpp:1198
  private insertMinimaAt(y: number): void {
    for (; this.minima[this.nextMinimum]?.point.y === y; this.nextMinimum++) {
      const [left, right] = boundsFrom(this.minima[this.nextMinimum]!);
      this.insertInOrder(left);
      left.windCount = windCountOf(left);
      right.windCount = left.windCount;
      insertAfter(left, right);

      if (isOnBoundary(left)) {
        this.drawing.open(left, right, left.bottom, true);
        this.joinAtSameX(left.previous, left, left.bottom);
      }
      while (right.next && right.isRightOf(right.next)) {
        this.cross(right, right.next, right.bottom);
      }
      this.joinAtSameX(right, right.next, right.bottom);
      this.schedule(right);
      this.schedule(left);
    }
  }

  private schedule(edge: SweepEdge): void {
    if (edge.isHorizontal()) this.horizontals.push(edge);
    else this.addScanline(edge.top.y);
  }

  // clipper.engine.cpp:1157
  private insertInOrder(edge: SweepEdge): void {
    if (!this.leftmost || !edge.isRightOf(this.leftmost)) {
      edge.next = this.leftmost;
      if (this.leftmost) this.leftmost.previous = edge;
      this.leftmost = edge;
      return;
    }
    let before = this.leftmost;
    while (before.next && edge.isRightOf(before.next)) {
      spendGeometryWork(1);
      before = before.next;
    }
    if (before.joinedTo === 'next') before = before.next!;
    insertAfter(before, edge);
  }

  // clipper.engine.cpp:2099
  private remove({ previous, next }: SweepEdge): void {
    if (previous) previous.next = next;
    else this.leftmost = next;
    if (next) next.previous = previous;
  }

  // clipper.engine.cpp:2447
  private crossEdgesBetween(bottomY: number, topY: number): void {
    const crossings = crossingsBetween(this.leftmost, bottomY, topY);
    for (let i = 0; i < crossings.length; i++) {
      let adjacent = i;
      while (!areNeighbours(crossings[adjacent]!)) {
        spendGeometryWork(1);
        adjacent++;
      }
      const { left, right, point } = crossings[adjacent]!;
      crossings[adjacent] = crossings[i]!;

      this.cross(left, right, point);
      left.currentX = point.x;
      right.currentX = point.x;
      this.joinNearPrevious(right, point);
      this.joinNearNext(left, point);
    }
  }

  /** Swaps two neighbours, and draws the point where they cross. */
  // clipper.engine.cpp:1783
  private cross(left: SweepEdge, right: SweepEdge, point: GridPoint): void {
    spendGeometryWork(1);
    this.drawing.unjoin(left, point);
    this.drawing.unjoin(right, point);
    left.windCount = windCountPast(left.windCount, right.windDirection);
    right.windCount = windCountPast(right.windCount, -left.windDirection);
    this.drawCrossing(left, right, point);
    this.swapNeighbours(left, right);
  }

  private drawCrossing(left: SweepEdge, right: SweepEdge, point: GridPoint): void {
    const { drawing } = this;
    const isLeftInside = Math.abs(left.windCount) > 1;
    const isRightInside = Math.abs(right.windCount) > 1;
    if (left.outline && right.outline) {
      const isEnd = isLeftInside || isRightInside;
      if (isEnd || left.drawsFront() || left.outline === right.outline) {
        drawing.close(left, right, point);
        if (!isEnd) drawing.open(left, right, point, false);
        return;
      }
      drawing.append(left, point);
      drawing.append(right, point);
      drawing.swap(left, right);
    } else if (left.outline) {
      if (isRightInside) return;
      drawing.append(left, point);
      drawing.swap(left, right);
    } else if (right.outline) {
      if (isLeftInside) return;
      drawing.append(right, point);
      drawing.swap(left, right);
    } else if (isOnBoundary(left) && isOnBoundary(right)) {
      drawing.open(left, right, point, false);
    }
  }

  // clipper.engine.cpp:2481
  private swapNeighbours(left: SweepEdge, right: SweepEdge): void {
    this.remove(left);
    insertAfter(right, left);
  }

  // clipper.engine.cpp:2707
  private finishTopsAt(y: number): void {
    let edge = this.leftmost;
    while (edge) {
      spendGeometryWork(1);
      if (edge.top.y !== y) {
        edge.currentX = edge.xAt(y);
        edge = edge.next;
        continue;
      }
      edge.currentX = edge.top.x;
      if (edge.isAtMaximum()) {
        edge = this.finishMaximum(edge);
        continue;
      }
      if (edge.outline) this.drawing.append(edge, edge.top);
      this.moveUp(edge);
      if (edge.isHorizontal()) this.horizontals.push(edge);
      edge = edge.next;
    }
  }

  /** Removes the edge and its pair at their maximum. Gives the edge to go on with. */
  // clipper.engine.cpp:2739
  private finishMaximum(edge: SweepEdge): SweepEdge | null {
    const { previous } = edge;
    let pair = edge.next;
    while (pair && pair.topVertex !== edge.topVertex) {
      spendGeometryWork(1);
      pair = pair.next;
    }
    // The pair is horizontal, and ends both edges when the sweep follows it.
    if (!pair) return edge.next;

    this.drawing.unjoin(edge, edge.top);
    this.drawing.unjoin(pair, pair.top);
    while (edge.next !== pair) this.cross(edge, edge.next!, edge.top);
    this.closeAt(edge, pair, edge.top);
    this.remove(edge);
    this.remove(pair);
    return previous ? previous.next : this.leftmost;
  }

  private closeAt(left: SweepEdge, right: SweepEdge, point: GridPoint): void {
    if (left.outline && right.outline) this.drawing.close(left, right, point);
  }

  /** Moves the edge past its top. A horizontal edge adds no scanline. */
  // clipper.engine.cpp:1742
  private moveUp(edge: SweepEdge): void {
    edge.advance();
    this.drawing.unjoin(edge, edge.bottom);
    if (edge.isHorizontal()) return;
    this.addScanline(edge.top.y);
    this.joinAtSameX(edge.previous, edge, edge.bottom);
    this.joinNearNext(edge, edge.bottom);
  }

  private followHorizontals(): void {
    for (let edge = this.horizontals.pop(); edge; edge = this.horizontals.pop()) {
      this.followHorizontal(edge);
    }
  }

  /** Crosses the edges along the horizontal run, up to the edge that goes on or to the maximum. */
  // clipper.engine.cpp:2536
  private followHorizontal(edge: SweepEdge): void {
    const maximum = edge.maximumOfRun();
    this.drawHorizontal(edge, { x: edge.currentX, y: edge.bottom.y });
    for (;;) {
      if (this.crossAlong(edge, maximum)) return;
      if (edge.pointAfterTop().y !== edge.top.y) break;
      if (edge.outline) this.drawing.append(edge, edge.top);
      this.moveUp(edge);
    }
    this.drawHorizontal(edge, edge.top);
    this.moveUp(edge);
  }

  private drawHorizontal(edge: SweepEdge, point: GridPoint): void {
    if (edge.outline) this.joins.touch(this.drawing.append(edge, point));
  }

  /** Crosses the edges over one horizontal edge. True where the run ended at its maximum. */
  private crossAlong(edge: SweepEdge, maximum: BoundaryVertex | null): boolean {
    const isLeftToRight = this.goesRight(edge, maximum);
    const step = isLeftToRight ? 'next' : 'previous';
    const end = edge.bottom.x === edge.top.x ? edge.currentX : edge.top.x;
    for (let met = edge[step]; met; met = edge[step]) {
      if (met.topVertex === maximum) {
        this.finishRun(edge, met, isLeftToRight);
        return true;
      }
      if (edge.topVertex !== maximum && isBeyond(met, edge, end, isLeftToRight)) return false;

      const point = { x: met.currentX, y: edge.bottom.y };
      if (isLeftToRight) {
        this.cross(edge, met, point);
        this.joinAtSameX(met.previous, met, point);
      } else {
        this.cross(met, edge, point);
        this.joinAtSameX(met, met.next, point);
      }
      edge.currentX = met.currentX;
      if (edge.outline) this.joins.touch(this.drawing.lastOf(edge));
    }
    return false;
  }

  // clipper.engine.cpp:2510
  private goesRight(edge: SweepEdge, maximum: BoundaryVertex | null): boolean {
    if (edge.bottom.x !== edge.top.x) return edge.currentX < edge.top.x;
    let pair = edge.next;
    while (pair && pair.topVertex !== maximum) {
      spendGeometryWork(1);
      pair = pair.next;
    }
    return pair !== null;
  }

  private finishRun(edge: SweepEdge, pair: SweepEdge, isLeftToRight: boolean): void {
    if (edge.outline) {
      this.drawing.unjoin(pair, pair.top);
      while (edge.topVertex !== pair.topVertex) {
        this.drawing.append(edge, edge.top);
        this.moveUp(edge);
      }
      if (isLeftToRight) this.closeAt(edge, pair, edge.top);
      else this.closeAt(pair, edge, edge.top);
    }
    this.remove(pair);
    this.remove(edge);
  }

  private joinAtSameX(left: SweepEdge | null, right: SweepEdge | null, point: GridPoint): void {
    if (left?.currentX === right?.currentX) this.joinIfOverlapping(left, right, point);
  }

  // clipper.engine.cpp:2811
  private joinNearPrevious(edge: SweepEdge, point: GridPoint): void {
    const { previous } = edge;
    if (
      previous &&
      squaredDistanceFromLine(point, previous.bottom, previous.top) <= MAX_SQUARED_JOIN_DISTANCE.toPrevious
    ) {
      this.joinIfOverlapping(previous, edge, point);
    }
  }

  // clipper.engine.cpp:2839
  private joinNearNext(edge: SweepEdge, point: GridPoint): void {
    const { next } = edge;
    if (next && squaredDistanceFromLine(point, next.bottom, next.top) <= MAX_SQUARED_JOIN_DISTANCE.toNext) {
      this.joinIfOverlapping(edge, next, point);
    }
  }

  private joinIfOverlapping(left: SweepEdge | null, right: SweepEdge | null, point: GridPoint): void {
    if (!left?.outline || !right?.outline) return;
    if (left.isHorizontal() || right.isHorizontal()) return;
    const isNearTop = point.y < Math.max(left.top.y, right.top.y) + TRIVIAL_JOIN_ROWS;
    const isAboveBottom = left.bottom.y > point.y || right.bottom.y > point.y;
    if (isNearTop && isAboveBottom) return;
    if (isCollinear(left.top, point, right.top)) this.drawing.join(left, right, point);
  }
}

const isOnBoundary = (edge: SweepEdge): boolean => Math.abs(edge.windCount) === 1;

const areNeighbours = ({ left, right }: Crossing): boolean => left.next === right || left.previous === right;

function insertAfter(before: SweepEdge, edge: SweepEdge): void {
  edge.previous = before;
  edge.next = before.next;
  if (before.next) before.next.previous = edge;
  before.next = edge;
}

// clipper.engine.cpp:1011
function windCountOf({ previous, windDirection }: SweepEdge): number {
  if (!previous) return windDirection;
  const isOutsidePrevious = previous.windCount * previous.windDirection < 0;
  if (isOutsidePrevious && isOnBoundary(previous)) return windDirection;
  if (previous.windDirection !== windDirection) return previous.windCount;
  return previous.windCount + windDirection;
}

/** The winding count after the edge crosses an edge of the direction. There is no count of zero. */
const windCountPast = (windCount: number, direction: number): number =>
  windCount + direction === 0 ? -windCount : windCount + direction;

/** Whether the horizontal edge ends before it reaches `met`. */
function isBeyond(met: SweepEdge, edge: SweepEdge, end: number, isLeftToRight: boolean): boolean {
  const sign = isLeftToRight ? 1 : -1;
  if ((met.currentX - end) * sign > 0) return true;
  if (met.currentX !== edge.top.x || met.isHorizontal()) return false;
  const after = edge.pointAfterTop();
  return (met.xAt(after.y) - after.x) * sign >= 0;
}
