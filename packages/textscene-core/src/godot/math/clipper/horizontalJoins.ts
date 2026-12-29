/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import type { OutlinePoint } from './outline.js';
import type { OutlineDrawing } from './outlineDrawing.js';

interface HorizontalSegment {
  left: OutlinePoint;
  right: OutlinePoint;
  isLeftToRight: boolean;
}

/** The horizontal segments of the outlines that lie on each other. The sweep joins them at its end. */
export class HorizontalJoins {
  /** Points on a horizontal segment of the current scanline. Cleared by `matchSegments`. */
  private touched: OutlinePoint[] = [];
  private readonly joins: { from: OutlinePoint; to: OutlinePoint }[] = [];

  touch(point: OutlinePoint): void {
    this.touched.push(point);
  }

  /** Pairs the segments of the scanline that overlap and go in opposite directions. */
  // clipper.engine.cpp:2218
  matchSegments(): void {
    const segments = this.touched
      .map(segmentThrough)
      .filter((segment) => segment !== null)
      .sort((a, b) => a.left.point.x - b.left.point.x);
    this.touched = [];
    for (let i = 0; i < segments.length; i++) {
      for (let k = i + 1; k < segments.length; k++) {
        spendGeometryWork(1);
        if (areOpposite(segments[i]!, segments[k]!)) this.pair(segments[i]!, segments[k]!);
      }
    }
  }

  private pair(first: HorizontalSegment, second: HorizontalSegment): void {
    if (first.isLeftToRight) {
      first.left = lastUpTo(second.left.point.x, first.left, 'next');
      second.left = lastUpTo(first.left.point.x, second.left, 'previous');
      this.addJoin(first.left, second.left);
    } else {
      first.left = lastUpTo(second.left.point.x, first.left, 'previous');
      second.left = lastUpTo(first.left.point.x, second.left, 'next');
      this.addJoin(second.left, first.left);
    }
  }

  private addJoin(from: OutlinePoint, to: OutlinePoint): void {
    this.joins.push({
      from: from.insertAfter(from.point),
      to: to.insertBefore(to.point),
    });
  }

  /** Links the paired segments. A join inside one outline cuts it in two. */
  // clipper.engine.cpp:2278
  apply(drawing: OutlineDrawing): void {
    for (const { from, to } of this.joins) {
      const outline = from.outline.holder();
      const other = to.outline.holder();
      const afterFrom = from.next;
      const beforeTo = to.previous;
      from.linkTo(to);
      beforeTo.linkTo(afterFrom);
      if (outline !== other) {
        other.yieldTo(outline);
        continue;
      }
      const cut = drawing.add(afterFrom);
      cut.claimPoints();
      if (outline.start!.outline === cut) {
        outline.start = from;
        from.outline = outline;
      }
    }
  }
}

/** The whole horizontal segment around the point. Null for one of no length, or one known already. */
// clipper.engine.cpp:2185
function segmentThrough(point: OutlinePoint): HorizontalSegment | null {
  const outline = point.outline.holder();
  const { y } = point.point;
  let first = point;
  let last = point;
  if (outline.frontEdge) {
    const front = outline.start!;
    const back = front.next;
    while (first !== back && first.previous.point.y === y) first = before(first);
    while (last !== front && last.next.point.y === y) last = after(last);
  } else {
    while (first.previous !== last && first.previous.point.y === y) first = before(first);
    while (last.next !== first && last.next.point.y === y) last = after(last);
  }
  if (first.point.x === last.point.x) return null;
  const isLeftToRight = first.point.x < last.point.x;
  const [left, right] = isLeftToRight ? [first, last] : [last, first];
  if (left.isKnownLeftEnd) return null;
  left.isKnownLeftEnd = true;
  return { left, right, isLeftToRight };
}

function before(point: OutlinePoint): OutlinePoint {
  spendGeometryWork(1);
  return point.previous;
}

function after(point: OutlinePoint): OutlinePoint {
  spendGeometryWork(1);
  return point.next;
}

const areOpposite = (a: HorizontalSegment, b: HorizontalSegment): boolean =>
  a.isLeftToRight !== b.isLeftToRight && b.left.point.x < a.right.point.x && b.right.point.x > a.left.point.x;

/** The last point of the segment, from `start` on, that is not beyond `x`. */
function lastUpTo(x: number, start: OutlinePoint, step: 'next' | 'previous'): OutlinePoint {
  const { y } = start.point;
  let at = start;
  while (at[step].point.y === y && at[step].point.x <= x) {
    spendGeometryWork(1);
    at = at[step];
  }
  return at;
}
