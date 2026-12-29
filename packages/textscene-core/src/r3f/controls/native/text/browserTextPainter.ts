/**
 * The painter of a face whose outlines this previewer cannot read: each glyph draws as browser
 * text, `fillText` or `strokeText` in the family of its registered `FontFace`. It is the only
 * painter that asks the browser's text rasteriser for a glyph.
 */
import type { Rect2 } from '../../../../godot/math/rect2';
import { getFontAscentPx, getFontLinePitchPx } from './fontMetrics';
import { colourRaster } from './glyphCoverage';
import { blankGlyphPainter } from './blankGlyphPainter';
import {
  INK_OVERSHOOT_PX,
  type GlyphPainter,
  type GlyphReach,
  type PlacedGlyph,
  type RasterFrame,
} from './glyphPainter';
import { isCanvasFontMetrics, type GlyphInk, type RegisteredCanvasFontMetrics } from './runtimeFontMetrics';
import type { CanvasTextCanvasLayout } from './canvasTextPainter';
import type { GlyphPlacement } from './textLayout';
import { scratchCanvas } from '../../../../utils/scratchCanvas';

/** The painter that draws each glyph of `face` as text in the family of its `FontFace`. */
// Each glyph draws at the pen `x` `textLayout.ts` computed, so a whole-string `fillText` cannot
// re-shape it with the ligatures or kerning the measurer folded in (`runtimeFontMetrics.ts`).
export function browserTextPainter(face: RegisteredCanvasFontMetrics): GlyphPainter {
  return {
    reachReader: (_skew, lineAscentPx) => (glyph) => textReachPx(glyph, lineAscentPx),
    paint: (glyphs, frame, colours) => {
      // A run of spaces alone draws no text, so it needs no 2D context.
      if (glyphs.length === 0) return blankGlyphPainter.paint(glyphs, frame, colours);
      const colour = colours.text;
      const { fontSizePx, skew, canvasLayout, strokeWidthPx } = frame;
      const ctx = textContext(canvasLayout, face.cssFontFamily, fontSizePx);
      if (!ctx) return null;
      paintGlyphTexts(ctx, glyphs, `rgb(${colour.join(', ')})`, skew, strokeWidthPx);
      const image = ctx.getImageData(0, 0, canvasLayout.canvasWidthPx, canvasLayout.canvasHeightPx);
      colourRaster(image, colour);
      return image;
    },
    rectReader: (frame) => textGlyphBoxReader(face, frame),
    inkRectReader: (frame) => textInkRectReader(face, frame),
  };
}

/**
 * The reach of a glyph the browser draws as text: the ink its face measured, where the face draws
 * the instance `measureText` measures. Else the larger of `lineAscentPx` and its face's own ascent
 * on each side: an ascent bounds the reach of any glyph.
 */
function textReachPx(glyph: GlyphPlacement, lineAscentPx: number): GlyphReach {
  const inkPx = measuredInkPx(glyph);
  if (!inkPx) {
    const reachPx = Math.max(lineAscentPx, getFontAscentPx(glyph.fontMetrics, glyph.fontSizePx));
    return { leftPx: reachPx, rightPx: glyph.advance + reachPx };
  }
  return { leftPx: Math.max(0, inkPx.left), rightPx: Math.max(glyph.advance, inkPx.right) };
}

/** The ink its face measured for a glyph, px. Undefined for an instance `measureText` does not measure. */
function measuredInkPx({ fontMetrics: face, char, fontSizePx }: GlyphPlacement): GlyphInk | undefined {
  if (!isCanvasFontMetrics(face) || face.drawnOpentype) return undefined;
  const ink = face.getGlyphInkUnits?.(char);
  if (!ink) return undefined;
  const pxPerUnit = fontSizePx / face.unitsPerEm;
  return {
    left: ink.left * pxPerUnit,
    right: ink.right * pxPerUnit,
    above: ink.above * pxPerUnit,
    below: ink.below * pxPerUnit,
  };
}

/**
 * Reads the box of a glyph the browser draws as text, which has no bitmap grid: from its pen to its
 * advance, between the ascent and the descent of the face, grown by `outlineRadiusPx` on each side
 * as the ring of an outline pass reaches. Godot's rectangle for it is not known.
 */
function textGlyphBoxReader(
  face: RegisteredCanvasFontMetrics,
  { fontSizePx, strokeWidthPx }: RasterFrame
): (glyph: PlacedGlyph) => Rect2 {
  const outlineRadiusPx = strokeWidthPx / 2;
  const ascentPx = getFontAscentPx(face, fontSizePx);
  const heightPx = getFontLinePitchPx(face, fontSizePx, 0);
  return ({ penX, baselineY, placement }) => ({
    x: penX - outlineRadiusPx,
    y: baselineY - ascentPx - outlineRadiusPx,
    w: placement.advance + 2 * outlineRadiusPx,
    h: heightPx + 2 * outlineRadiusPx,
  });
}

/** The pixels past its box that the antialiasing of a glyph reaches. */
const ANTIALIAS_PX = 1;

/** Reads the box of all the ink of a glyph in whole pixels, so that a snap of its quad stretches none. */
function textInkRectReader(
  face: RegisteredCanvasFontMetrics,
  { fontSizePx, skew, strokeWidthPx }: RasterFrame
): (glyph: PlacedGlyph) => Rect2 {
  const ascentPx = getFontAscentPx(face, fontSizePx);
  const descentPx = getFontLinePitchPx(face, fontSizePx, 0) - ascentPx;
  const outlineRadiusPx = strokeWidthPx / 2;
  const marginPx = outlineRadiusPx + ANTIALIAS_PX;
  return ({ penX, baselineY, placement }) => {
    const growthPx = placement.emboldenGrowthPx ?? 0;
    const { leftPx, rightPx } = textReachPx(placement, ascentPx);
    const inkPx = measuredInkPx(placement);
    const abovePx = Math.max(ascentPx, inkPx?.above ?? 0) + growthPx + outlineRadiusPx + INK_OVERSHOOT_PX;
    const belowPx = Math.max(descentPx, inkPx?.below ?? 0) + outlineRadiusPx + INK_OVERSHOOT_PX;
    const leanAbovePx = skew * abovePx;
    const leanBelowPx = -skew * belowPx;
    const x = Math.floor(penX - leftPx - marginPx + Math.min(leanAbovePx, leanBelowPx));
    const y = Math.floor(baselineY - abovePx);
    const right = Math.ceil(penX + rightPx + growthPx + marginPx + Math.max(leanAbovePx, leanBelowPx));
    return { x, y, w: right - x, h: Math.ceil(baselineY + belowPx) - y };
  };
}

/**
 * A CPU canvas the size of the raster, set to the font `cssFontFamily` names: the CPU rasteriser
 * covers by exact area where the GPU raster thins small glyphs (`textRun.md`). Null where the
 * document has no 2D context.
 */
function textContext(
  { canvasWidthPx, canvasHeightPx }: CanvasTextCanvasLayout,
  cssFontFamily: string,
  fontSizePx: number
): CanvasRenderingContext2D | null {
  const canvas = scratchCanvas(canvasWidthPx, canvasHeightPx);
  // One 2D context type for both canvases: their drawing members are the same.
  const ctx = canvas?.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | null | undefined;
  if (!ctx) return null;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${fontSizePx}px "${cssFontFamily}"`;
  return ctx;
}

/**
 * Sets `ctx` to stroke the outline ring of each glyph. FreeType's `FT_Glyph_Stroke` exports both
 * borders, an annulus a centred canvas stroke of the same width paints (`text_server_adv.cpp:1383-1390`).
 * `LINEJOIN_ROUND`/`LINECAP_BUTT` are that stroker's settings (`:1383`).
 */
function setStrokeStyle(ctx: CanvasRenderingContext2D, cssColour: string, strokeWidthPx: number): void {
  ctx.strokeStyle = cssColour;
  ctx.lineWidth = strokeWidthPx;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
}

/**
 * Sets `ctx` to fill each glyph. The stroke of an emboldened fill (`paintEmboldenedFill`) is the
 * fill's colour, mitred as `FT_Outline_Embolden` mitres its corners.
 */
function setFillStyle(ctx: CanvasRenderingContext2D, cssColour: string): void {
  ctx.fillStyle = cssColour;
  ctx.strokeStyle = cssColour;
  ctx.lineJoin = 'miter';
}

/** Paints each glyph of `glyphs` as text, sheared about its own origin as Godot shears a glyph. */
function paintGlyphTexts(
  ctx: CanvasRenderingContext2D,
  glyphs: readonly PlacedGlyph[],
  cssColour: string,
  skew: number,
  strokeWidthPx: number
): void {
  const isStroked = strokeWidthPx > 0;
  if (isStroked) setStrokeStyle(ctx, cssColour, strokeWidthPx);
  else setFillStyle(ctx, cssColour);
  for (const glyph of glyphs) {
    if (skew === 0) {
      paintGlyphText(ctx, glyph, isStroked);
      continue;
    }
    ctx.save();
    shearAboutBaseline(ctx, skew, glyph.baselineY);
    paintGlyphText(ctx, glyph, isStroked);
    ctx.restore();
  }
}

/** Paints `glyph` as text in the style `ctx` holds. */
function paintGlyphText(
  ctx: CanvasRenderingContext2D,
  { placement: { char, emboldenGrowthPx }, penX, baselineY }: PlacedGlyph,
  isStroked: boolean
): void {
  if (isStroked) ctx.strokeText(char, penX, baselineY);
  else if (emboldenGrowthPx) paintEmboldenedFill(ctx, char, penX, baselineY, emboldenGrowthPx);
  else ctx.fillText(char, penX, baselineY);
}

/**
 * Fills the glyph, then strokes it with a centred line of the growth's width, drawn at the
 * shift. Both cover the same ink as the emboldened outline. FreeType mitres the corners, as the
 * `miter` join does, so the caller sets it. `fillText` snaps its baseline to a whole pixel, so the
 * fill can sit up to half a pixel off its own stroke.
 */
function paintEmboldenedFill(
  ctx: CanvasRenderingContext2D,
  char: string,
  penX: number,
  baselineY: number,
  growthPx: number
): void {
  const x = penX + growthPx / 2;
  const y = baselineY - growthPx / 2;
  ctx.fillText(char, x, y);
  ctx.lineWidth = growthPx;
  ctx.strokeText(char, x, y);
}

/** Shears what the context draws next about `baselineY`: x' = x - skew * (y - baselineY). */
function shearAboutBaseline(ctx: CanvasRenderingContext2D, skew: number, baselineY: number): void {
  ctx.transform(1, 0, -skew, 1, skew * baselineY, 0);
}
