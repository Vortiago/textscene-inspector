/**
 * The geometry of a Control clip: a node-local rect placed on the canvas, rounded as Godot rounds
 * its scissor, and turned into "keep inside" clip planes. See `controlClipping.md`.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import * as THREE from 'three';
import { round as godotRound } from '../../../godot/math/math';
import { storedReal } from '../../../godot/math/real';
import { rect2SetInto, type Rect2 } from '../../../godot/math/rect2';
import type { Transform2DColumns } from '../../../godot/math/transform2d';

/**
 * Appends a node's own planes to the inherited ones, which only narrows. With no
 * own planes it returns `inherited` itself, so a Provider re-renders no consumer.
 * Only the unquantized path accumulates: with a rect, the result is 4 planes.
 */
export function withAdditionalClipPlanes(
  inherited: readonly THREE.Plane[],
  own: readonly THREE.Plane[]
): readonly THREE.Plane[] {
  return own.length === 0 ? inherited : [...inherited, ...own];
}

/** Clip planes test a world position, so the planes of a node-local rect need the group's `matrixWorld`. */
export function localRectClipPlanes(rect: Rect2): THREE.Plane[] {
  return localRectClipPlanesInto(
    Array.from({ length: 4 }, () => new THREE.Plane()),
    rect
  );
}

/**
 * {@link localRectClipPlanes} written into four planes, in the order left, right, bottom, top.
 * @perFrame
 */
export function localRectClipPlanesInto(planes: THREE.Plane[], rect: Rect2): THREE.Plane[] {
  planes[0]!.setComponents(1, 0, 0, -rect.x);
  planes[1]!.setComponents(-1, 0, 0, rect.x + rect.w);
  planes[2]!.setComponents(0, 1, 0, rect.y + rect.h);
  planes[3]!.setComponents(0, -1, 0, -rect.y);
  return planes;
}

/**
 * How far a basis vector may lean off its axis and still count as axis-aligned.
 * Three writes exact zeros for a zero-rotation Euler, so this absorbs
 * composition slack, not a near-miss angle.
 */
const AXIS_ALIGNMENT_EPSILON = 1e-6;

/**
 * A node-local `rect` on the canvas, or null where `matrixWorld` turns it.
 * @perFrame
 */
export function worldClipRectInto(out: Rect2, rect: Rect2, matrixWorld: THREE.Matrix4): Rect2 | null {
  const e = matrixWorld.elements;
  if (isTurned(e[1]!, e[4]!)) return null;
  const x = e[0]! * rect.x + e[12]!;
  const y = e[5]! * rect.y - e[13]!;
  return extentInto(out, x, y, e[0]! * rect.w, e[5]! * rect.h);
}

/**
 * The rect of positive size with a corner at (`x`, `y`): a mirrored axis gives a negative size.
 * @perFrame
 */
function extentInto(out: Rect2, x: number, y: number, w: number, h: number): Rect2 {
  return rect2SetInto(out, Math.min(x, x + w), Math.min(y, y + h), Math.abs(w), Math.abs(h));
}

/**
 * A canvas `rect` in pixels of the target `screen` maps to, or null where `screen` turns the canvas.
 * @perFrame
 */
export function targetClipRectInto(out: Rect2, rect: Rect2, screen: Transform2DColumns): Rect2 | null {
  if (isTurned(screen.b, screen.c)) return null;
  const x = rect.x * screen.a + screen.tx;
  const y = rect.y * screen.d + screen.ty;
  const { x: left, y: top, w, h } = extentInto(out, x, y, rect.w * screen.a, rect.h * screen.d);
  return rect2SetInto(out, storedReal(left), storedReal(top), storedReal(w), storedReal(h));
}

/**
 * {@link targetClipRectInto} the other way: the canvas rect that covers `rect` of the target.
 * @perFrame
 */
export function canvasClipRectInto(out: Rect2, rect: Rect2, screen: Transform2DColumns): Rect2 {
  const x = (rect.x - screen.tx) / screen.a;
  const y = (rect.y - screen.ty) / screen.d;
  return extentInto(out, x, y, rect.w / screen.a, rect.h / screen.d);
}

// renderer_canvas_cull.cpp:422-423
/**
 * `rect` on whole pixels. Position and size round apart, so the far edge is not `round(x + w)`.
 * @perFrame
 */
export function quantizeClipRectInto(out: Rect2, rect: Rect2): Rect2 {
  return rect2SetInto(out, godotRound(rect.x), godotRound(rect.y), godotRound(rect.w), godotRound(rect.h));
}

/** @perFrame */
function isTurned(xAxisLean: number, yAxisLean: number): boolean {
  return Math.abs(xAxisLean) > AXIS_ALIGNMENT_EPSILON || Math.abs(yAxisLean) > AXIS_ALIGNMENT_EPSILON;
}
