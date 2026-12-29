/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { isSamePoint, type GridPoint } from './gridGeometry.js';
import { Outline, OutlinePoint } from './outline.js';
import type { SweepEdge } from './sweepEdge.js';

/** The outlines that the edges of one sweep draw. */
export class OutlineDrawing {
  readonly outlines: Outline[] = [];
  /** Whether two ends met that cannot join. The sweep has no result then. */
  hasFailed = false;

  add(start: OutlinePoint | null, owner: Outline | null): Outline {
    const outline = new Outline(this.outlines.length, start, owner);
    this.outlines.push(outline);
    return outline;
  }

  /** Starts an outline between two neighbours. `isMinimum` says that no drawn area ends here. */
  // clipper.engine.cpp:1332
  open(left: SweepEdge, right: SweepEdge, point: GridPoint, isMinimum: boolean): void {
    const outline = this.add(null, null);
    left.outline = outline;
    right.outline = outline;

    let before = left.previous;
    while (before && !before.outline) before = before.previous;
    const isBeforeFront = before !== null && before.drawsFront();
    const isLeftFront = isBeforeFront !== isMinimum;
    outline.frontEdge = isLeftFront ? left : right;
    outline.backEdge = isLeftFront ? right : left;
    outline.start = new OutlinePoint(point, outline);
  }

  /** Adds the point to the end that the edge draws. Gives the point at that end. */
  // clipper.engine.cpp:1497
  append(edge: SweepEdge, point: GridPoint): OutlinePoint {
    const outline = edge.outline!;
    const last = this.lastOf(edge);
    if (isSamePoint(point, last.point)) return last;
    const added = outline.start!.insertAfter(point);
    if (edge.drawsFront()) outline.start = added;
    return added;
  }

  // clipper.engine.cpp:2495
  lastOf(edge: SweepEdge): OutlinePoint {
    const start = edge.outline!.start!;
    return edge.drawsFront() ? start : start.next;
  }

  /** Ends the drawing of both edges at a point where they meet. */
  // clipper.engine.cpp:1380
  close(left: SweepEdge, right: SweepEdge, point: GridPoint): void {
    this.unjoin(left, point);
    this.unjoin(right, point);
    if (left.drawsFront() === right.drawsFront()) {
      this.hasFailed = true;
      return;
    }

    const end = this.append(left, point);
    if (left.outline !== right.outline) {
      this.connect(left, right);
      return;
    }
    const outline = left.outline!;
    outline.start = end;
    outline.frontEdge!.outline = null;
    outline.backEdge!.outline = null;
    outline.frontEdge = null;
    outline.backEdge = null;
    if (outline.owner && !outline.owner.frontEdge) outline.owner = outline.owner.holder();
  }

  /** Appends the newer of two outlines to the older one. Ends the drawing of both edges. */
  // clipper.engine.cpp:1435
  connect(a: SweepEdge, b: SweepEdge): void {
    const [kept, taken] = a.outline!.index < b.outline!.index ? [a, b] : [b, a];
    const outline = kept.outline!;
    const takenOutline = taken.outline!;
    const start = outline.start!;
    const takenStart = takenOutline.start!;
    const end = start.next;
    start.linkTo(takenStart.next);
    takenStart.linkTo(end);

    if (kept.drawsFront()) {
      outline.start = takenStart;
      outline.frontEdge = takenOutline.frontEdge;
      if (outline.frontEdge) outline.frontEdge.outline = outline;
    } else {
      outline.backEdge = takenOutline.backEdge;
      if (outline.backEdge) outline.backEdge.outline = outline;
    }
    takenOutline.frontEdge = null;
    takenOutline.backEdge = null;
    takenOutline.start = null;
    takenOutline.joinTo(outline);
    kept.outline = null;
    taken.outline = null;
  }

  /** Draws the edges on as one where they lie on each other. */
  // clipper.engine.cpp:2811, :2839
  join(left: SweepEdge, right: SweepEdge, point: GridPoint): void {
    if (left.outline === right.outline) this.close(left, right, point);
    else this.connect(left, right);
    left.joinedTo = 'next';
    right.joinedTo = 'previous';
  }

  /** Draws a joined edge and its neighbour apart again, from the point on. */
  // clipper.engine.cpp:2795
  unjoin(edge: SweepEdge, point: GridPoint): void {
    if (!edge.joinedTo) return;
    const [left, right] = edge.joinedTo === 'next' ? [edge, edge.next!] : [edge.previous!, edge];
    left.joinedTo = null;
    right.joinedTo = null;
    this.open(left, right, point, true);
  }

  /** Gives each edge the end that the other one draws. */
  // clipper.engine.cpp:336
  swap(a: SweepEdge, b: SweepEdge): void {
    const ofA = a.outline;
    const ofB = b.outline;
    if (ofA && ofA === ofB) {
      ofA.swapEnds();
      return;
    }
    ofA?.replaceEdge(a, b);
    ofB?.replaceEdge(b, a);
    a.outline = ofB;
    b.outline = ofA;
  }
}
