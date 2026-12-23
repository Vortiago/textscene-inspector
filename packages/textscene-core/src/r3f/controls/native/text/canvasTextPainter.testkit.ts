import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';
import {
  computeCanvasTextCanvasLayout,
  rasterBlockPx,
  type CanvasTextCanvasLayout,
} from './canvasTextPainter';
import type { TextLayoutResult } from './textLayout';

/** The canvas of a fill with no mip chain, at a whole pixel of its item unless a test names the phase. */
export function plainCanvasLayout(
  layout: TextLayoutResult,
  skew: number,
  strokeWidthPx = 0,
  originPhasePx: Readonly<Vector2> = VECTOR2_ZERO
): CanvasTextCanvasLayout {
  return computeCanvasTextCanvasLayout(layout, skew, strokeWidthPx, originPhasePx, rasterBlockPx(false));
}
