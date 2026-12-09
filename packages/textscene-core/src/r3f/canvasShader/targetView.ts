import type * as THREE from 'three';
import type { MutableTransform2D, Transform2DColumns } from '../../godot/math/transform2d';
import type { Rect2 } from '../../godot/math/rect2';
import { canvasDataTransformInto } from './canvasTransforms';

/** Where a light row is read from: the render's camera and target, and the canvas it lights. */
export interface CanvasLightView {
  readonly camera: THREE.Camera;
  readonly size: { readonly width: number; readonly height: number };
  /** `p_canvas_transform`: the canvas transform of the canvas the rows light, in target pixels. */
  readonly canvasTransform: Transform2DColumns;
}

/** A render's camera and target, the whole of which is Godot's viewport, as the editor's is its panel. */
export type TargetView = Omit<CanvasLightView, 'canvasTransform'>;

/**
 * Writes `object`'s local frame into `out` as the camera's transform into target pixels.
 * @perFrame
 */
export function onScreenInto(
  out: MutableTransform2D,
  view: TargetView,
  object: THREE.Object3D | null
): Transform2DColumns {
  return canvasDataTransformInto(out, view.camera, object, view.size);
}

/**
 * `clip_rect` (renderer_viewport.cpp:390): the whole target.
 * @perFrame
 */
export function clipRectInto(out: Rect2, { size }: TargetView): Rect2 {
  out.x = 0;
  out.y = 0;
  out.w = size.width;
  out.h = size.height;
  return out;
}
