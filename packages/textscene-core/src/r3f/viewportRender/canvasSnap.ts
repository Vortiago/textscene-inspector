import type { Vector2 } from '../../godot/math/vector';
import { snappedCanvasOrigin } from '../../godot/rendering/pixelSnap';
import { framedExtent, type OrthoFrame } from './viewportFraming';

/** What the snap of a viewport's canvas transform to pixels reads. */
export interface CanvasSnap {
  /** The view as its Camera2D frames it. */
  readonly view: OrthoFrame;
  /** The canvas units one unzoomed view shows. */
  readonly canvasSize: Vector2;
  // renderer_viewport.cpp:55-57
  readonly viewportSize: Vector2;
}

// renderer_viewport.cpp:60-72
/**
 * How far, in canvas units, the snap moves the canvas of a layer with `follow_viewport_scale` `scale`.
 * @perFrame
 */
export function canvasSnapMoveInto(
  out: Vector2,
  { view, canvasSize, viewportSize }: CanvasSnap,
  scale = 1
): Vector2 {
  const width = framedExtent(canvasSize.x);
  const height = framedExtent(canvasSize.y);
  const zoomX = width / (view.right - view.left);
  const zoomY = height / (view.top - view.bottom);
  const centreX = view.position[0];
  const threeY = view.position[1];
  const cos = Math.cos(view.rotation);
  const sin = Math.sin(view.rotation);
  // camera_2d.cpp:263-275
  const originX = width / 2 - zoomX * (cos * centreX + sin * threeY);
  const originY = height / 2 - zoomY * (sin * centreX - cos * threeY);
  const moveX = (snappedCanvasOrigin(originX * scale, viewportSize.x) / scale - originX) / zoomX;
  const moveY = (snappedCanvasOrigin(originY * scale, viewportSize.y) / scale - originY) / zoomY;
  out.x = cos * moveX + sin * moveY;
  out.y = cos * moveY - sin * moveX;
  return out;
}

/** `snap.view` moved so that the root canvas lands on whole pixels. */
export function snappedView(snap: CanvasSnap): OrthoFrame {
  const move = canvasSnapMoveInto({ x: 0, y: 0 }, snap);
  const [x, y, z] = snap.view.position;
  return { ...snap.view, position: [x - move.x, y + move.y, z] };
}
