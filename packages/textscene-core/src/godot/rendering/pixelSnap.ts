/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { storedReal as f } from '../math/real';
import type { Vector2 } from '../math/vector';
import type { MutableTransform2D, Transform2DColumns } from '../math/transform2d';

// canvas.glsl:293
/** What the canvas shader adds to a UV with a vertex snap, y down. */
export const SNAP_UV_NUDGE = 1e-5;

// renderer_canvas_cull.cpp:360-363
/**
 * One axis of an item's origin, or of the rect a sprite draws.
 * @canonical Round a canvas item origin to a pixel
 * @perFrame
 */
export function snappedItemOrigin(value: number): number {
  return Math.floor(f(f(value) + 0.5));
}

/** @canonical Round the point of a canvas item to a pixel */
export function snappedItemPoint({ x, y }: Vector2): Vector2 {
  return { x: snappedItemOrigin(x), y: snappedItemOrigin(y) };
}

/**
 * An item's transform in its parent with its origin snapped.
 *
 * @canonical Round the origin of a canvas item transform
 */
export function withSnappedOrigin(local: Transform2DColumns): Transform2DColumns {
  return { ...local, tx: snappedItemOrigin(local.tx), ty: snappedItemOrigin(local.ty) };
}

/**
 * {@link withSnappedOrigin} on `transform` itself, for a loop that allocates nothing.
 * @canonical Round the origin of a canvas item transform in place
 * @perFrame
 */
export function snapOrigin(transform: MutableTransform2D): void {
  transform.tx = snappedItemOrigin(transform.tx);
  transform.ty = snappedItemOrigin(transform.ty);
}

// renderer_viewport.cpp:50-72
/**
 * One axis of a canvas transform's origin.
 * @canonical Round a canvas transform origin to a pixel
 * @perFrame
 */
export function snappedCanvasOrigin(value: number, viewportLength: number): number {
  // `+ 0` turns -0 into 0.
  return Math.ceil(f(f(value) - halfPixelOf(viewportLength))) + 0;
}

// parallax_2d.cpp:84-93
/**
 * One axis of the screen offset a camera gives a Parallax2D.
 * @perFrame
 */
export function snappedScreenOffset(value: number, viewportLength: number): number {
  return Math.floor(f(f(value) + halfPixelOf(viewportLength)));
}

/** An odd viewport's centre already sits half a pixel off. */
function halfPixelOf(viewportLength: number): number {
  return Math.trunc(viewportLength) % 2 ? 0 : 0.5;
}
