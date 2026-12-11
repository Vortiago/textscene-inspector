import { maxOf, minOf } from '../../../godot/math/extremes.js';
import { ZERO_RECT, type Rect2 } from '../../../godot/math/rect2.js';
import {
  transform2DBasisXform,
  transform2DFromParts,
  transform2DGetRotation,
  transform2DGetScale,
  transform2DOrigin,
  type Transform2DColumns,
} from '../../../godot/math/transform2d.js';
import type { StageView } from '../../world2D/stageView.js';
import { CANVAS_ITEM_EDITOR_FRAME_FILL } from '../../../godot/editors/canvasItemEditorPlugin.js';
import { CMP_EPSILON } from '../../../godot/math/math.js';

interface StageSize {
  width: number;
  height: number;
}

/** A rect's bounds after the rotation `basis` (transform_2d.h:229-240). */
function rotatedRect(basis: Transform2DColumns, rect: Rect2): Rect2 {
  const corners = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x, y: rect.y + rect.h },
    { x: rect.x + rect.w, y: rect.y + rect.h },
  ].map((corner) => transform2DBasisXform(basis, corner));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = minOf(xs);
  const y = minOf(ys);
  return { x, y, w: maxOf(xs) - x, h: maxOf(ys) - y };
}

/** canvas_item_editor_plugin.cpp:5168-5192. A null `editRect` frames the origin. */
export function selectionRect(global: Transform2DColumns, editRect: Rect2 | null): Rect2 {
  const origin = transform2DOrigin(global);
  const scale = transform2DGetScale(global);
  const turned = rotatedRect(
    transform2DFromParts(transform2DGetRotation(global), { x: 1, y: 1 }, 0, { x: 0, y: 0 }),
    editRect ?? ZERO_RECT
  );
  return {
    x: origin.x + scale.x * turned.x,
    y: origin.y + scale.y * turned.y,
    w: scale.x * turned.w,
    h: scale.y * turned.h,
  };
}

/** `center_at` (canvas_item_editor_plugin.cpp:5561-5565): the view offset moves in whole canvas pixels. */
function centerAt(view: StageView, point: { x: number; y: number }, stage: StageSize): StageView {
  const { pan, zoom } = view;
  const offsetX = stage.width / 2 - (pan.x + point.x * zoom);
  const offsetY = stage.height / 2 - (pan.y + point.y * zoom);
  return {
    zoom,
    pan: { x: pan.x + Math.round(offsetX / zoom) * zoom, y: pan.y + Math.round(offsetY / zoom) * zoom },
  };
}

const centreOf = (rect: Rect2) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

/**
 * `VIEW_FRAME_TO_SELECTION` (:5213-5223). `clampZoom` holds the zoom to the stage's own range.
 * @perFrame
 */
export function frameSelection(
  view: StageView,
  rect: Rect2,
  stage: StageSize,
  clampZoom: (zoom: number) => number
): StageView {
  const isFramable = rect.w > CMP_EPSILON && rect.h > CMP_EPSILON;
  const fit = Math.min(stage.width / rect.w, stage.height / rect.h) * CANVAS_ITEM_EDITOR_FRAME_FILL;
  return centerAt({ pan: view.pan, zoom: isFramable ? clampZoom(fit) : view.zoom }, centreOf(rect), stage);
}

/**
 * `VIEW_CENTER_TO_SELECTION` (:5225).
 * @perFrame
 */
export function centerSelection(view: StageView, rect: Rect2, stage: StageSize): StageView {
  return centerAt(view, centreOf(rect), stage);
}
