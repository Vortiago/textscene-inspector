/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { HorizontalAlignment } from '../../../../godot/math/alignment';

/**
 * `text_paragraph.cpp:887-922`.
 * @param lineWidthPx `shaped_text_get_width`, ceiled.
 * @canonical Horizontal shift of a shaped line in its paragraph box
 */
export function paragraphLineShiftPx(
  lineWidthPx: number,
  boxWidthPx: number,
  alignment: number,
  isRtl: boolean
): number {
  if (boxWidthPx <= 0) return 0;
  const widthDeltaPx = boxWidthPx - lineWidthPx;
  switch (alignment) {
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_FILL:
      return isRtl ? widthDeltaPx : 0;
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_CENTER:
      if (lineWidthPx <= boxWidthPx) return Math.floor(widthDeltaPx / 2);
      return isRtl ? widthDeltaPx : 0;
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_RIGHT:
      return widthDeltaPx;
    default:
      return 0;
  }
}
