import type { Rect2 } from '../../../../godot/math/rect2';

/** The blank pixels around a cell, which a linear filter reads at the edge of its quad. */
const CELL_GAP_PX = 1;

/** Where each glyph of a run sits in a raster that overlaps none. */
export interface GlyphCells {
  readonly cells: readonly Rect2[];
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Rows of cells, each whole pixels from its rect, so that the glyph rasterises alike in both. */
export function packGlyphCells(rects: readonly Rect2[], leastRowWidthPx: number): GlyphCells {
  // At least a square: a tall raster passes `MAX_TEXTURE_SIZE`.
  const areaPx = rects.reduce((sum, { w, h }) => sum + (w + 2 * CELL_GAP_PX) * (h + 2 * CELL_GAP_PX), 0);
  const rowWidthPx = Math.max(leastRowWidthPx, Math.ceil(Math.sqrt(areaPx)));
  let widthPx = rowWidthPx;
  let left = CELL_GAP_PX;
  let top = CELL_GAP_PX;
  let bottom = top;
  const cells = rects.map(({ x, y, w, h }) => {
    const [fractionX, fractionY] = [x - Math.floor(x), y - Math.floor(y)];
    const cellWidth = Math.ceil(fractionX + w) + CELL_GAP_PX;
    if (left > CELL_GAP_PX && left + cellWidth > rowWidthPx) {
      left = CELL_GAP_PX;
      top = bottom;
    }
    const cell = { x: left + fractionX, y: top + fractionY, w, h };
    left += cellWidth;
    widthPx = Math.max(widthPx, left);
    bottom = Math.max(bottom, top + Math.ceil(fractionY + h) + CELL_GAP_PX);
    return cell;
  });
  return { cells, widthPx, heightPx: bottom };
}
