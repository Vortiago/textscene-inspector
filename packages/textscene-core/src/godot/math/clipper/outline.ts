/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import type { GridPoint } from './gridGeometry.js';
import type { SweepEdge } from './sweepEdge.js';

/** An output path. The sweep draws it from both of its ends. */
export class Outline {
  frontEdge: SweepEdge | null = null;
  backEdge: SweepEdge | null = null;

  constructor(
    readonly index: number,
    /** The point at the front end. The next one is at the back end. Null once another outline took them. */
    public start: OutlinePoint | null,
    /** The outline that took the points of this one. */
    public owner: Outline | null
  ) {}

  /** The outline that has the points of this one now. */
  // clipper.engine.cpp:412
  holder(): Outline | null {
    return this.start ? this : (this.owner?.holder() ?? null);
  }

  /** Gives this outline an owner. Breaks the circle that this can close. */
  // clipper.engine.cpp:478
  joinTo(owner: Outline): void {
    owner.owner = owner.owner?.holder() ?? null;
    let ancestor: Outline | null = owner;
    while (ancestor && ancestor !== this) ancestor = ancestor.owner;
    if (ancestor) owner.owner = this.owner;
    this.owner = owner;
  }

  replaceEdge(edge: SweepEdge, replacement: SweepEdge): void {
    if (this.frontEdge === edge) this.frontEdge = replacement;
    else this.backEdge = replacement;
  }

  swapEnds(): void {
    [this.frontEdge, this.backEdge] = [this.backEdge, this.frontEdge];
  }

  claimPoints(): void {
    let at = this.start!;
    do {
      at.outline = this;
      at = at.next;
    } while (at !== this.start);
  }
}

/** A corner of an output path, in a ring. A new one is a ring of its own. */
export class OutlinePoint {
  next: OutlinePoint = this;
  previous: OutlinePoint = this;
  /** Whether `HorizontalJoins` knows the horizontal segment that has its left end here. */
  isKnownLeftEnd = false;

  constructor(
    readonly point: GridPoint,
    public outline: Outline
  ) {}

  linkTo(next: OutlinePoint): void {
    this.next = next;
    next.previous = this;
  }

  insertAfter(point: GridPoint): OutlinePoint {
    const inserted = new OutlinePoint(point, this.outline);
    inserted.linkTo(this.next);
    this.linkTo(inserted);
    return inserted;
  }

  insertBefore(point: GridPoint): OutlinePoint {
    const inserted = new OutlinePoint(point, this.outline);
    this.previous.linkTo(inserted);
    inserted.linkTo(this);
    return inserted;
  }
}
