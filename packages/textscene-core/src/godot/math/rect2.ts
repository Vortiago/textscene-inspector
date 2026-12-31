/**
 * `Rect2` (`core/math/rect2.h`) as position and size, in Godot pixels with +Y down. A rect from an
 * empty bounding box is inverted, with an infinite position and a negative infinite size, and
 * meets nothing. A Control rect stays +Y down: the walker flips a solved rect to a three.js
 * position (`[rect.x, -rect.y, 0]`).
 */

import { cMax, cMin } from './math.js';
import { storedReal } from './real.js';
import type { Vector2 } from './vector.js';

export interface Rect2 {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The empty rect at the origin. Shared, so a caller must not write to it. */
export const ZERO_RECT: Rect2 = Object.freeze({ x: 0, y: 0, w: 0, h: 0 });

/**
 * The rect a `Rect2` field holds after `value` is assigned to it.
 *
 * @canonical A stored Rect2
 */
export function storedRect(value: Rect2): Rect2 {
  return { x: storedReal(value.x), y: storedReal(value.y), w: storedReal(value.w), h: storedReal(value.h) };
}

/**
 * `Rect2::intersects` without borders (`rect2.h:54-89`): rects that only touch miss.
 * @perFrame
 */
export function rect2Intersects(a: Rect2, b: Rect2): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * `Rect2::intersects` with borders (`rect2.h:60-72`): rects that only touch meet.
 * @perFrame
 */
export function rect2Touches(a: Rect2, b: Rect2): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * `Rect2::has_point` (`rect2.h:206-223`): the far edges are outside.
 *
 * @canonical Whether a Rect2 holds a point
 */
export function rect2HasPoint(r: Rect2, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/**
 * `Rect2::operator==` (`rect2.h:209`).
 *
 * @canonical Whether two Rect2 are equal
 * @perFrame
 */
export function rect2Equals(a: Rect2, b: Rect2): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** `Rect2::intersection` (`rect2.h:148-163`): the overlap, or the all-zero `Rect2()` for none. */
export function rect2Intersection(a: Rect2, b: Rect2): Rect2 {
  return rect2IntersectionInto({ x: 0, y: 0, w: 0, h: 0 }, a, b);
}

/**
 * {@link rect2Intersection} written into `out`, which may be `a` or `b`.
 * @perFrame
 */
export function rect2IntersectionInto(out: Rect2, a: Rect2, b: Rect2): Rect2 {
  if (!rect2Intersects(a, b)) return rect2SetInto(out, 0, 0, 0, 0);
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return rect2SetInto(out, x, y, right - x, bottom - y);
}

/**
 * Writes each value that differs into `out`, and each zero so a -0 lands: storing a fraction boxes it.
 * @perFrame
 */
export function rect2SetInto(out: Rect2, x: number, y: number, w: number, h: number): Rect2 {
  if (out.x !== x || x === 0) out.x = x;
  if (out.y !== y || y === 0) out.y = y;
  if (out.w !== w || w === 0) out.w = w;
  if (out.h !== h || h === 0) out.h = h;
  return out;
}

/**
 * The rect from `min` to `max`, each stored in float as `Rect2::expand_to` does (`rect2.h:254`).
 * @perFrame
 */
export function rect2FromCornersInto(
  out: Rect2,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Rect2 {
  const x = storedReal(minX);
  const y = storedReal(minY);
  return rect2SetInto(out, x, y, storedReal(storedReal(maxX) - x), storedReal(storedReal(maxY) - y));
}

// rect2.h:254
/** @canonical A Rect2 grown to hold a point, in float32 */
export function rect2ExpandTo(r: Rect2, point: Vector2): Rect2 {
  const x = storedReal(point.x);
  const y = storedReal(point.y);
  return rect2FromCornersInto(
    { x: 0, y: 0, w: 0, h: 0 },
    cMin(x, r.x),
    cMin(y, r.y),
    cMax(x, storedReal(r.x + r.w)),
    cMax(y, storedReal(r.y + r.h))
  );
}

/** @canonical The four corners of a Rect2, from its position along x first */
export function rect2Corners({ x, y, w, h }: Rect2): [Vector2, Vector2, Vector2, Vector2] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

/**
 * `Rect2::merge` (`rect2.h:165-180`): the smallest rect that holds both.
 * @perFrame
 */
export function rect2Merge(a: Rect2, b: Rect2): Rect2 {
  return rect2MergeInto({ x: 0, y: 0, w: 0, h: 0 }, a, b);
}

/**
 * {@link rect2Merge} written into `out`, which may be `a` or `b`.
 * @perFrame
 */
export function rect2MergeInto(out: Rect2, a: Rect2, b: Rect2): Rect2 {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.max(a.x + a.w, b.x + b.w) - x;
  out.h = Math.max(a.y + a.h, b.y + b.h) - y;
  out.w = w;
  out.x = x;
  out.y = y;
  return out;
}

/**
 * `Rect2::grow` (`rect2.h:212-225`): each edge moved out by `amount`.
 * @perFrame
 */
export function rect2Grow(r: Rect2, amount: number): Rect2 {
  return { x: r.x - amount, y: r.y - amount, w: r.w + amount * 2, h: r.h + amount * 2 };
}

/** `Rect2::grow_individual` (`rect2.h:238-246`): each edge moved out by its own side's amount. */
export function rect2GrowIndividual(
  r: Rect2,
  sides: { left: number; top: number; right: number; bottom: number }
): Rect2 {
  return {
    x: r.x - sides.left,
    y: r.y - sides.top,
    w: r.w + sides.left + sides.right,
    h: r.h + sides.top + sides.bottom,
  };
}
