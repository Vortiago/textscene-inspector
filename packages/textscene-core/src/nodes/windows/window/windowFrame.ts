import type { Rect2 } from '../../../godot/math/rect2';
import type { ViewportFrame } from '../../../r3f/editRect/windowFrames';
import type { WindowViewportScale } from './contentScale';

/** `Window::get_popup_base_transform` below the embedder (window.cpp:3144-3146), as the frame draws it. */
export function windowFrameOf(
  place: Rect2,
  { sizeOverride, renderSize, canvasScale, drawRect }: WindowViewportScale
): ViewportFrame {
  const hasOverride = sizeOverride.x > 0 && sizeOverride.y > 0;
  const units = hasOverride ? sizeOverride : { x: renderSize.x / canvasScale, y: renderSize.y / canvasScale };
  const a = units.x > 0 ? drawRect.w / units.x : 0;
  const d = units.y > 0 ? drawRect.h / units.y : 0;
  return {
    transform: { a, b: 0, c: 0, d, tx: place.x + drawRect.x, ty: place.y + drawRect.y },
    visibleSize: units,
  };
}
