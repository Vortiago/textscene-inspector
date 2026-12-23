import {
  drawnExtentPx,
  glyphSpanReader,
  MAX_RASTER_WIDTH_PX,
  rasterPadsPx,
  type PxSpan,
} from './canvasTextPainter';
import { splitLayout } from './splitLayout';
import type { GlyphPlacement, TextLayoutResult } from './textLayout';

/** What a raster adds to its span and pads at most: a phase, and an edge rounded out on each side. */
const RASTER_ROUNDING_PX = 3;

interface GlyphSpan extends PxSpan {
  readonly glyph: GlyphPlacement;
}

/** `layout`, shaped on a canvas face, as one layout for each raster that WebGL 2 has a texture for. */
export function rasterLayouts(
  layout: TextLayoutResult,
  strokeWidthPx: number,
  blockPx: number
): readonly TextLayoutResult[] {
  const skew = layout.fontMetrics.skew ?? 0;
  const padsPx = 2 * rasterPadsPx(layout, skew, strokeWidthPx).x + RASTER_ROUNDING_PX + blockPx - 1;
  const maxSpanPx = MAX_RASTER_WIDTH_PX - padsPx;
  const { startPx, endPx } = drawnExtentPx(layout, skew);
  // Most runs fit one raster, which their extent tells without a sorted list of their glyphs.
  if (endPx - startPx <= maxSpanPx) return [layout];
  const rasterOf = rastersByGlyph(glyphSpans(layout, skew), maxSpanPx);
  if (new Set(rasterOf.values()).size <= 1) return [layout];
  return [...splitLayout(layout, (glyph) => rasterOf.get(glyph)).values()];
}

/** The span of each glyph of `layout` with a finite pen, from left to right. */
function glyphSpans(layout: TextLayoutResult, skew: number): GlyphSpan[] {
  const spanOf = glyphSpanReader(layout, skew);
  const spans = layout.lines.flatMap(({ glyphs }) =>
    glyphs.flatMap((glyph) => {
      const span = spanOf(glyph);
      return span ? [{ ...span, glyph }] : [];
    })
  );
  return spans.sort((a, b) => a.startPx - b.startPx);
}

/** The index of the raster of each glyph: a glyph that ends past `maxSpanPx` starts the next raster. */
function rastersByGlyph(spans: readonly GlyphSpan[], maxSpanPx: number): Map<GlyphPlacement, number> {
  const rasterOf = new Map<GlyphPlacement, number>();
  let raster = -1;
  let rasterStartPx = -Infinity;
  for (const { glyph, startPx, endPx } of spans) {
    if (endPx - rasterStartPx > maxSpanPx) {
      raster++;
      rasterStartPx = startPx;
    }
    rasterOf.set(glyph, raster);
  }
  return rasterOf;
}
