import type * as THREE from 'three';
import type { MutableTransform2D, Transform2DColumns } from '../../godot/math/transform2d';
import type { Rect2 } from '../../godot/math/rect2';
import { transformInViewportInto, type TargetViewport } from '../../shaders/canvas/canvasBindings';
import { canvasDataTransformInto, targetViewportInto } from './canvasTransforms';

/** Where a light row is read from: the render's camera and target, and the canvas it lights. */
export interface CanvasLightView {
  readonly camera: THREE.Camera;
  readonly size: { readonly width: number; readonly height: number };
  /** Godot's viewport in the target, or undefined for the whole target. */
  readonly viewport: TargetViewport | undefined;
  /** `p_canvas_transform`: the canvas transform of the canvas the rows light, in viewport pixels. */
  readonly canvasTransform: Transform2DColumns;
}

/** A render's camera and target, and Godot's viewport in it. */
export type TargetView = Omit<CanvasLightView, 'canvasTransform'>;

/**
 * Writes `object`'s local frame into `out` as the camera's transform into Godot's viewport pixels.
 * @perFrame
 */
export function onScreenInto(
  out: MutableTransform2D,
  view: TargetView,
  object: THREE.Object3D | null
): Transform2DColumns {
  canvasDataTransformInto(out, view.camera, object, view.size);
  return view.viewport ? transformInViewportInto(out, out, view.viewport) : out;
}

const WHOLE_TARGET = { x: 0, y: 0, scale: 1 } as const;

/**
 * `clip_rect` (renderer_viewport.cpp:390): the whole target, as the editor's viewport is the panel.
 * @perFrame
 */
export function clipRectInto(out: Rect2, { viewport, size }: TargetView): Rect2 {
  const { x, y, scale } = viewport ?? WHOLE_TARGET;
  out.x = (0 - x) / scale;
  out.y = (0 - y) / scale;
  out.w = size.width / scale;
  out.h = size.height / scale;
  return out;
}

/** Written only by `targetViewOf`. */
const viewport: TargetViewport = { x: 0, y: 0, width: 0, height: 0, scale: 1 };

/**
 * The view of `camera` on a `size` target, its viewport valid until the next call.
 * @perFrame
 */
export function targetViewOf(
  camera: THREE.Camera,
  size: { readonly width: number; readonly height: number }
): TargetView {
  return { camera, size, viewport: targetViewportInto(viewport, camera, size) };
}
