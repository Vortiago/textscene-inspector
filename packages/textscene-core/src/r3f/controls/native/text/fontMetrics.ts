/**
 * The font-metrics contract the native Control text engine shapes against, and the px quantisation
 * every implementation shares, from design-unit data alone. The whole-pixel advance round above the
 * subpixel threshold carries a remainder, so it lives in `textLayout.ts`. This module imports only
 * object caches from `utils`, so no consumer pulls in Open Sans's baked data.
 */

import { maxOf } from '../../../../godot/math/extremes.js';
import { perObject } from '@textscene/utils/perObject';
import { identityKey } from '../../../../utils/identityKey';
import { recentlyRead } from '../../../../utils/recentlyRead';
import type { LookupGlyph } from './autofit/openTypeGdef';
import type { SizedClusterOffsets } from './fallbackMarkPositioning';
import type { RunGlyph, RunShaping } from './glyphRun';
import type { SfntOutlines } from './sfntOutlines';
import type { StrikeSize } from './strike/strikeSize';

/**
 * Which glyph-painting path a `FontMetrics` pairs with, since shaping is font-agnostic but
 * rasterisation is not. `'bundled'` is the baked numbers of the bundled font
 * (`openSansFontMetrics.ts`), which a run draws as the bundled canvas face (`bundledCanvasFace.ts`).
 * `'canvas'` is a face the canvas painter draws into one raster (`runtimeFontMetrics.ts`).
 * `'bitmap'` is a BMFont (`bitmapFontMetrics.ts`) drawn from its page images.
 */
type FontMetricsKind = 'bundled' | 'canvas' | 'bitmap';

/**
 * Raw, design-unit font metrics a shaper needs. The functions below scale them
 * through `unitsPerEm` and `fontSizePx`. An implementation never scales them itself.
 */
export interface FontMetrics {
  /** Which glyph-painting path this metrics object pairs with. */
  readonly kind: FontMetricsKind;
  /**
   * The px one design unit is drawn at, `fontSizePx / unitsPerEm` when absent. Only a fixed-size
   * font sets it, as Godot scales it by its scale mode, and then no FreeType rounding applies to
   * its ascent, descent, advance or kerning.
   */
  readonly pxPerUnit?: (fontSizePx: number) => number;
  /** Design units per em (`hhea`/`head` table `unitsPerEm`): the scale denominator for every raw unit below. */
  readonly unitsPerEm: number;
  /** `hhea` ascender, design units (positive, upward), before `getFontAscentPx` rounds it. */
  readonly ascent: number;
  /** `hhea` descender magnitude, design units (positive), before `getFontLinePitchPx` rounds it. */
  readonly descent: number;
  /** Whether the face maps `ch` to a glyph, `_font_has_char`. A face that cannot tell answers true. */
  hasGlyph(ch: string): boolean;
  /**
   * The glyphs each cluster of a run draws at the default instance, as the face's `GSUB` shapes the
   * run whole. Absent for a face whose glyphs this previewer cannot read: each cluster draws its
   * characters, normalised against `hasGlyph`.
   */
  readonly shaping?: RunShaping;
  /**
   * Where the marks of a shaped cluster sit against its base, px, y up. Absent for a face with no
   * glyphs to read: a cluster with a mark then draws a glyph for each character.
   */
  readonly markOffsets?: SizedClusterOffsets;
  /**
   * The `GPOS` kerning of a pair of glyphs at the face's instance. Absent for a face with no `GPOS`
   * to read.
   */
  readonly getGlyphKerning?: GlyphKerningReader;
  /**
   * A character's own advance at the default instance, design units, or `null` for no glyph (a shaper
   * then takes `averageAdvanceUnits`). The layout reads it only for a character the run shaping did
   * not read: a face with no `shaping`, or a character the face draws apart (`drawsApart`). A
   * wrapper that changes it for a shaped character changes nothing. FreeType takes the advance of a
   * font with no `HVAR` from its phantom points at a size, so an instance has none in design units:
   * `getInstanceAdvance26_6`.
   */
  getGlyphAdvanceUnits(ch: string): number | null;
  /**
   * Whether the layout draws `ch` apart from the run shaping, as a glyph of its own whose advance is
   * `getGlyphAdvanceUnits`: Godot's embedded object, whose glyph takes the object's width and no
   * HarfBuzz glyph (`text_server_adv.cpp:7368-7387`). Absent is none.
   */
  readonly drawsApart?: (ch: string) => boolean;
  /**
   * The advance in 26.6 of a glyph at `fontSizePx`, at the face's instance: the shaped glyph, else
   * the glyph of its character there. Null for no glyph, and where the glyph keeps the default
   * advance. Present exactly where the face has `drawnOpentype`.
   */
  readonly getInstanceAdvance26_6?: (glyph: KernGlyph, fontSizePx: number) => number | null;
  /**
   * The rest of the face's **Fallback chain**, in order. A character the face lacks draws from the
   * first of them that has it. The list is flat: the `fallbacks` of an entry are not read. Absent is none.
   */
  readonly fallbacks?: readonly FontMetrics[];
  /** Pairwise advance adjustment for two adjacent characters, design units, or `0` when the font has no entry for the pair. */
  getKerningAdjustmentUnits(a: string, b: string): number;
  /** This font's typical glyph width (such as OS/2 `xAvgCharWidth`), design units: the fallback advance for a character outside its charset. */
  readonly averageAdvanceUnits: number;
  /**
   * FreeType's `underline_position`, design units, y up: the centre of the stroke, below the baseline
   * when negative (`sfntUnderline.ts`). Absent is 0, as FreeType gives a face with no `post` and
   * Godot a BMFont.
   */
  readonly underlinePosition?: number;
  /** FreeType's `underline_thickness`, design units. Absent is 0. */
  readonly underlineThickness?: number;
  /** `FontVariation.variation_embolden` of this face. Absent is 0, no embolden. */
  readonly embolden?: number;
  /**
   * The shear of `FontVariation.variation_transform` of this face: its `Transform2D` x basis `y`,
   * `FT_Matrix.xy` (`text_server_adv.cpp:1318-1320`). A glyph moves right by `skew` per px above
   * the baseline. Absent is 0, upright.
   */
  readonly skew?: number;
  /**
   * `FontVariation.variation_opentype` of this face, where its `outlines` draw an instance other than
   * the default. Absent is the default instance.
   */
  readonly opentype?: OpentypeCoordinates;
  /**
   * The axis values that the `outlines` draw as an instance other than the default, else absent: at
   * the default, FreeType and HarfBuzz draw the font itself, so the face draws as it does without a
   * variation.
   */
  readonly drawnOpentype?: OpentypeCoordinates;
  /** The `spacing_*` of the `FontVariation` this face draws for (`fontSpacing.ts`). Absent is none. */
  readonly spacing?: FontSpacing;
  /** `FontVariation.baseline_offset`: a glyph moves down this share of ascent plus descent. Absent is 0. */
  readonly baselineOffset?: number;
  /** The top plus bottom spacing `Font::get_height` adds, from the named font (`font.cpp:219`). */
  readonly heightSpacingPx?: number;
  /**
   * The glyph outlines that the text of an emboldened, sheared or varied canvas face follows. Absent
   * for a face that needs none. Null for a font whose outlines this previewer cannot read: its text
   * stays on `fillText` and `strokeText`.
   */
  readonly outlines?: SfntOutlines | null;
}

/** The extra px a face adds, by `TextServer::SpacingType`: Godot stores each as an int. */
export interface FontSpacing {
  /** Added to the ascent of each line the face draws in. */
  readonly top: number;
  /** Added to the descent of each line the face draws in. */
  readonly bottom: number;
  /** Added to the advance of each whitespace glyph, in place of `glyph` when not 0. */
  readonly space: number;
  /** Added to the advance of each glyph. */
  readonly glyph: number;
}

/** The kerning of a pair of glyphs. Null, not no kerning, where the kerning of their characters stands. */
export type GlyphKerningReader = (left: LookupGlyph, right: LookupGlyph) => PairKerning | null;

/**
 * The x advance one `GPOS` value record adds to a pair: its own in design units, and the delta of
 * its variation device table. HarfBuzz scales and rounds each apart (`ValueFormat.hh:108,140`).
 */
export interface KerningValue {
  readonly units: number;
  readonly deltaUnits: number;
}

/** The value records that kern a pair of glyphs, in the order HarfBuzz applies them. */
export type PairKerning = readonly KerningValue[];

/** A pair that no value record kerns. */
export const NO_KERNING: PairKerning = Object.freeze([]);

/** The fields of a face whose glyphs this previewer reads from its font file (`sfntFaceGlyphs.ts`). */
export type FaceGlyphs = Pick<FontMetrics, 'shaping' | 'markOffsets' | 'getGlyphKerning'>;

/**
 * `units` scaled to `fontSizePx` as `units * (fontSizePx / unitsPerEm)`, which `units * fontSizePx
 * / unitsPerEm` matches bit for bit only at a power-of-two `unitsPerEm`. No rule stops at this
 * float: ascent and descent ceil to whole pixels, and an advance goes through FreeType's and
 * HarfBuzz's fixed-point chain to whole 1/64 px.
 */
function unitsToPx(
  units: number,
  metrics: Pick<FontMetrics, 'unitsPerEm' | 'pxPerUnit'>,
  fontSizePx: number
): number {
  return units * (metrics.pxPerUnit?.(fontSizePx) ?? fontSizePx / metrics.unitsPerEm);
}

/**
 * Ascent rounded up to a whole pixel, as FreeType's 26.6 size metrics
 * (`face->size->metrics.ascender`) are (`modules/text_server_adv/text_server_adv.cpp:1515-1516`).
 * A line's baseline sits this far below its top (`rich_text_label.cpp:1049`), and
 * every baseline-relative quantity adds to this value rather than re-deriving it.
 */
export function getFontAscentPx(
  metrics: Pick<FontMetrics, 'ascent' | 'unitsPerEm' | 'pxPerUnit' | 'outlines'>,
  fontSizePx: number
): number {
  const strike = faceStrikeSize(metrics, fontSizePx);
  if (strike) return strikeExtentPx(strike).ascentPx;
  const ascentPx = unitsToPx(metrics.ascent, metrics, fontSizePx);
  // A fixed-size font returns its cached ascent scaled, with no FreeType round (`:2907-2912`).
  return metrics.pxPerUnit ? ascentPx : Math.ceil(ascentPx);
}

/**
 * Pixel line pitch: ascent and descent each ceil to a whole pixel before the sum
 * (`modules/text_server_adv/text_server_adv.cpp:1515-1516`). A float sum rounded once
 * undershoots by about 1px, as measured against Godot. At Open Sans SemiBold 16 with
 * Label's spacing: ceil(2189*16/2048) + ceil(600*16/2048) + 3 = 18 + 5 + 3 = 26.
 */
// `lineSpacingPx` has no default: `Math::round(3 * scale)` is the table's
// `Label/line_spacing`, and other controls read another key or none.
export function getFontLinePitchPx(
  metrics: Pick<FontMetrics, 'ascent' | 'descent' | 'unitsPerEm' | 'pxPerUnit' | 'outlines'>,
  fontSizePx: number,
  lineSpacingPx: number
): number {
  const strike = faceStrikeSize(metrics, fontSizePx);
  if (strike) {
    const { ascentPx, descentPx } = strikeExtentPx(strike);
    return Math.ceil(ascentPx + descentPx) + lineSpacingPx;
  }
  // A fixed-size font sums its scaled ascent and descent, and the shaped size ceils the sum
  // (`text_server_adv.cpp:7524-7537`).
  if (metrics.pxPerUnit) {
    return Math.ceil(unitsToPx(metrics.ascent + metrics.descent, metrics, fontSizePx)) + lineSpacingPx;
  }
  const ascentPx = getFontAscentPx(metrics, fontSizePx);
  const descentPx = Math.ceil(unitsToPx(metrics.descent, metrics, fontSizePx));
  return ascentPx + descentPx + lineSpacingPx;
}

/** Descent px: the pitch less the ascent, so the ceiling rule reads once (`text_server_adv.cpp:1515`). */
export function getFontDescentPx(
  metrics: Pick<FontMetrics, 'ascent' | 'descent' | 'unitsPerEm' | 'pxPerUnit' | 'outlines'>,
  fontSizePx: number
): number {
  // A fixed-size font returns its cached descent scaled, with no FreeType round (`:2941-2943`).
  if (metrics.pxPerUnit && !faceStrikeSize(metrics, fontSizePx)) {
    return unitsToPx(metrics.descent, metrics, fontSizePx);
  }
  return getFontLinePitchPx(metrics, fontSizePx, 0) - getFontAscentPx(metrics, fontSizePx);
}

/** The underline stroke of a face or a shaped line, px. */
export interface UnderlinePx {
  /** Down from the baseline to the centre of the stroke. */
  readonly positionPx: number;
  /** Before a drawer's 1 px floor. */
  readonly thicknessPx: number;
}

/**
 * `_font_get_underline_position` and `_font_get_underline_thickness` at `fontSizePx`: FreeType's
 * values scaled to 26.6 by `y_scale`, the position negated to point down (`text_server_adv.cpp:1517-1518`).
 * A fixed-size face scales its own (`:2976-2981`).
 */
export function getFontUnderlinePx(
  metrics: Pick<FontMetrics, 'underlinePosition' | 'underlineThickness' | 'unitsPerEm' | 'pxPerUnit'>,
  fontSizePx: number
): UnderlinePx {
  const position = metrics.underlinePosition ?? 0;
  const thickness = metrics.underlineThickness ?? 0;
  if (metrics.pxPerUnit) {
    return {
      positionPx: unitsToPx(-position, metrics, fontSizePx),
      thicknessPx: unitsToPx(thickness, metrics, fontSizePx),
    };
  }
  // `y_scale` equals `x_scale`: Godot requests the same width and height.
  const yScale = getFontOutlineScale(metrics.unitsPerEm, fontSizePx);
  return {
    positionPx: -ftMulFix(position, yScale) / FIXED_26_6_ONE,
    thicknessPx: ftMulFix(thickness, yScale) / FIXED_26_6_ONE,
  };
}

/**
 * The strike a face draws `fontSizePx` from (`strike/faceStrikes.ts`), or null for a face whose
 * glyphs load at the font size itself.
 */
export function faceStrikeSize(
  metrics: Pick<FontMetrics, 'outlines'>,
  fontSizePx: number
): StrikeSize | null {
  return metrics.outlines?.strikes?.sizeAt(fontSizePx) ?? null;
}

/**
 * Godot's ascent and descent of a face drawn from a strike: FreeType's size metrics at the strike,
 * times the strike's scale, with no rounding (`text_server_adv.cpp:1515-1516`).
 */
function strikeExtentPx({ ascender, descender, scale }: StrikeSize): { ascentPx: number; descentPx: number } {
  return { ascentPx: (ascender / FIXED_26_6_ONE) * scale, descentPx: (-descender / FIXED_26_6_ONE) * scale };
}

/** 1.0 in FreeType's 16.16 fixed point (`FT_Fixed`). */
export const FIXED_16_16_ONE = 65536;

/** 1.0 px in FreeType's 26.6 fixed point (`FT_F26Dot6`). */
export const FIXED_26_6_ONE = 64;

/**
 * `freetype/include/freetype/fttypes.h`'s `FT_DivFix` (`freetype/src/base/ftcalc.c`):
 * `a / b` in 16.16, rounded half up on the magnitude (`q = ( ( (FT_UInt64)a << 16 ) +
 * ( b >> 1 ) ) / b`), then signed. A division, not a shift: the intermediate exceeds 32 bits.
 * A zero divisor gives the largest 32-bit magnitude, signed by `a`, not infinity.
 */
export function ftDivFix(a: number, b: number): number {
  if (b === 0) return a < 0 ? -0x7fffffff : 0x7fffffff;
  const sign = Math.sign(a) * Math.sign(b);
  const magnitude = Math.floor((Math.abs(a) * FIXED_16_16_ONE + Math.floor(Math.abs(b) / 2)) / Math.abs(b));
  return sign * magnitude;
}

/**
 * `freetype/src/base/ftcalc.c`'s `FT_MulDiv`: `a * b / c`, rounded half up on the magnitude. A zero
 * `c` gives the largest 32-bit magnitude, signed by `a * b`.
 * @canonical FreeType's `a * b / c` in integers
 */
export function ftMulDiv(a: number, b: number, c: number): number {
  if (c === 0) return a * b < 0 ? -0x7fffffff : 0x7fffffff;
  const sign = Math.sign(a) * Math.sign(b) * Math.sign(c);
  return sign * Math.floor((Math.abs(a) * Math.abs(b) + Math.floor(Math.abs(c) / 2)) / Math.abs(c));
}

/** `freetype/src/base/ftcalc.c`'s `FT_MulFix`: `a * b / 65536`, rounded half up on the magnitude. */
export function ftMulFix(a: number, b: number): number {
  return ftMulDiv(a, b, FIXED_16_16_ONE);
}

/** `FT_PIX_FLOOR`: down to a whole pixel in 26.6. */
export function pixFloor(value: number): number {
  return Math.floor(value / FIXED_26_6_ONE) * FIXED_26_6_ONE;
}

/** `FT_PIX_ROUND`: to the nearest whole pixel in 26.6, half up. */
export function pixRound(value: number): number {
  return pixFloor(value + FIXED_26_6_ONE / 2);
}

/** `FT_PIX_CEIL`: up to a whole pixel in 26.6. */
export function pixCeil(value: number): number {
  return pixFloor(value + FIXED_26_6_ONE - 1);
}

/**
 * The `FT_Size_Request` Godot issues: `FT_SIZE_REQUEST_TYPE_NOMINAL` at `width =
 * height = sz * 64` with zero resolutions (`text_server_adv.cpp:1500-1507`, `sz` at
 * `:1481`, `p_size * 64` at `text_server_adv.h:396-403`). The size API takes
 * `int64_t`, so Godot's shaping size is always whole pixels.
 */
// `freetype/src/base/ftobjs.c:3257-3258,3295-3320`: `x_scale = FT_DivFix(sz * 64, unitsPerEm)`.
// `:3350-3361`: `x_ppem = (sz * 64 + 32) >> 6`, the size rounded to whole pixels,
// which `text_server_adv.cpp:1509` divides by for `fd->scale`.
function freeTypeSizeRequest(unitsPerEm: number, fontSizePx: number): { xScale: number; ppem: number } {
  // `req.width = sz * 64.0` lands in an `FT_Long`, truncating toward zero.
  const requested26_6 = Math.trunc(fontSizePx * FIXED_26_6_ONE);
  return { xScale: ftDivFix(requested26_6, unitsPerEm), ppem: (requested26_6 + 32) >> 6 };
}

/**
 * The ppem and the 16.16 scale of a TrueType glyph load at `fontSizePx` (`ttobjs.c`,
 * `tt_size_reset`). A font whose `head` flags round the ppem scales by the whole-pixel size,
 * which a whole-pixel request already is.
 */
export function freeTypeTrueTypeSize(
  unitsPerEm: number,
  fontSizePx: number,
  isPpemRounded: boolean
): { scale: number; ppem: number } {
  const { xScale, ppem } = freeTypeSizeRequest(unitsPerEm, fontSizePx);
  return { scale: isPpemRounded ? ftDivFix(ppem * FIXED_26_6_ONE, unitsPerEm) : xScale, ppem };
}

/**
 * FreeType's `x_scale` for `fontSizePx`: the 16.16 factor that takes a design-unit coordinate to 26.6
 * px (`FT_MulFix(units, scale)`), which scales every outline point Godot reads
 * (`text_server_adv.cpp:3613`, `FT_Load_Glyph`).
 */
export function getFontOutlineScale(unitsPerEm: number, fontSizePx: number): number {
  return freeTypeSizeRequest(unitsPerEm, fontSizePx).xScale;
}

/** `servers/text/text_server.h:172`: the largest font size `SUBPIXEL_POSITIONING_AUTO` still positions subpixel-precisely. */
const SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE = 20;
/** `servers/text/text_server.h:173`: the largest font size `SUBPIXEL_POSITIONING_AUTO` positions to a quarter pixel. */
const SUBPIXEL_POSITIONING_ONE_QUARTER_MAX_SIZE = 16;

/**
 * Godot's `scale != 1.0` (`text_server_adv.cpp:4082`): a fixed-size font drawn off its own size, or
 * a fractional size, which Godot's `int64_t` API cannot express. A whole-pixel size of an outline
 * font has `fd->scale` `sz / y_ppem` (`text_server_adv.cpp:1509`), so it is never scaled.
 */
export function fontIsScaled(
  fontSizePx: number,
  metrics: Pick<FontMetrics, 'pxPerUnit' | 'outlines'>
): boolean {
  const scale = metrics.pxPerUnit?.(fontSizePx) ?? faceStrikeSize(metrics, fontSizePx)?.scale ?? 1;
  return scale !== 1 || !Number.isInteger(fontSizePx);
}

/**
 * Godot's `subpos` (`text_server_adv.cpp:6936`) under the default
 * `SUBPIXEL_POSITIONING_AUTO` (`text_server_adv.h:343`): true at or below 20 px
 * (`servers/text/text_server.h:172`). When false, `text_server_adv.cpp:7079-7084`
 * rounds every advance to a whole pixel, so a Label at 28 has integer pen positions.
 */
export function fontUsesSubpixelPositioning(
  fontSizePx: number,
  metrics: Pick<FontMetrics, 'pxPerUnit' | 'outlines'>
): boolean {
  return fontIsScaled(fontSizePx, metrics) || fontSizePx <= SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE;
}

/**
 * The half step `_font_draw_glyph` adds to a pen before it floors it, by the size's subpixel steps
 * (`text_server_adv.cpp:4074-4079`): a quarter pixel's half at or below 16 px, a half pixel's half at
 * or below 20 px, else none.
 */
export function subpixelHalfStepPx(fontSizePx: number): number {
  if (fontSizePx <= SUBPIXEL_POSITIONING_ONE_QUARTER_MAX_SIZE) return 0.125;
  return fontSizePx <= SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE ? 0.25 : 0;
}

/** The subpixel steps per pixel Godot draws a glyph raster for at `fontSizePx`: 4, 2 or 1 (`text_server_adv.cpp:4024-4029`). */
export function subpixelStepsPerPx(fontSizePx: number): number {
  const halfStepPx = subpixelHalfStepPx(fontSizePx);
  return halfStepPx === 0 ? 1 : 0.5 / halfStepPx;
}

/**
 * Where a canvas item draws a glyph whose pen is at `xPx`: `_font_draw_glyph` floors the pen
 * after a quarter or half step and draws the glyph raster for that step
 * (`text_server_adv.cpp:4024-4029,4074-4084`), so the ink starts on a 1/4, 1/2 or whole pixel.
 * A scaled face (`fontIsScaled`) skips the floor, so its pen stays.
 */
export function canvasGlyphPenXPx(
  xPx: number,
  fontSizePx: number,
  metrics: Pick<FontMetrics, 'pxPerUnit' | 'outlines'>
): number {
  if (fontIsScaled(fontSizePx, metrics)) return xPx;
  const stepsPerPx = subpixelStepsPerPx(fontSizePx);
  return Math.floor(stepsPerPx * (xPx + subpixelHalfStepPx(fontSizePx))) / stepsPerPx;
}

/**
 * A character's advance in px, through FreeType's and HarfBuzz's fixed-point
 * chain, not the continuous scale: Godot's advance is HarfBuzz's `x_advance`
 * (`text_server_adv.cpp:7077`). A missing glyph takes `averageAdvanceUnits`,
 * so the line does not collapse around it.
 */
export function getFontGlyphAdvancePx(metrics: FontMetrics, ch: string, fontSizePx: number): number {
  const units = metrics.getGlyphAdvanceUnits(ch) ?? metrics.averageAdvanceUnits;
  return advancePx(metrics, units, { char: ch }, fontSizePx);
}

/**
 * The advance in px of a glyph of a shaped run. The run shaping is the one source of the advance of
 * a glyph it read: HarfBuzz reads the advance by glyph (`hb-ft.cc:519,523`) and Godot takes its
 * `x_advance` (`text_server_adv.cpp:7077`), so a character advance cannot serve a substituted glyph
 * or a ligature. Only a glyph the run shaping did not read takes `getFontGlyphAdvancePx` of its
 * character. The instance advance of a varied face comes before both (`advancePx`).
 */
export function getFontRunGlyphAdvancePx(
  metrics: FontMetrics,
  glyph: Pick<RunGlyph, 'char' | 'glyph' | 'advanceUnits'>,
  fontSizePx: number
): number {
  if (glyph.glyph === undefined || glyph.advanceUnits === undefined)
    return getFontGlyphAdvancePx(metrics, glyph.char, fontSizePx);
  return advancePx(metrics, glyph.advanceUnits, glyph, fontSizePx);
}

/** The advance of `glyph` at the face's instance, else its default advance of `units`. */
function advancePx(metrics: FontMetrics, units: number, glyph: KernGlyph, fontSizePx: number): number {
  // A bitmap font's advance reaches HarfBuzz in 26.6 as `advance * 64` and leaves as
  // `advance * scale` (`text_server_adv.cpp:130,7077`): no FreeType chain.
  if (metrics.pxPerUnit) return unitsToPx(units, metrics, fontSizePx);
  // A strike's face shapes at the strike's scale, and draws the advance at Godot's (`:7077`). Its
  // bitmaps load only at the default instance, so the instance's advance stays unread.
  const strike = faceStrikeSize(metrics, fontSizePx);
  if (strike) return (advance26_6AtScale(units, strike.xScale) / FIXED_26_6_ONE) * strike.scale;
  const advanceAtInstance = metrics.getInstanceAdvance26_6?.(glyph, fontSizePx);
  if (advanceAtInstance != null) return advanceAtInstance / FIXED_26_6_ONE;
  // The error only adds width, so a run of odd advances can push
  // `shapedTextSizeWidthPx`'s ceil a whole pixel wider, as in Godot.
  return glyphAdvance26_6(units, metrics.unitsPerEm, fontSizePx) / FIXED_26_6_ONE;
}

// 1. `freetype/src/base/ftadvanc.c:52`: `FT_MulFix(1024 * advance, x_scale)` to 16.16, half up.
// 2. `thirdparty/harfbuzz/src/hb-ft.cc:519,523`: `(v + (1<<9)) >> 10` to 26.6, half up.
//    Unhinted (`hb-ft.cc:115`: `FT_LOAD_DEFAULT | FT_LOAD_NO_HINTING`), the raw-`hmtx` path (`ftadvanc.c:124-131`).
// At 2048 units and 16px this is `ceil(units / 2) / 64`: 1/128 px wider for an odd advance.
/** An advance of `units` in 26.6, through the two steps above. */
export function glyphAdvance26_6(units: number, unitsPerEm: number, fontSizePx: number): number {
  return advance26_6AtScale(units, freeTypeSizeRequest(unitsPerEm, fontSizePx).xScale);
}

/** An advance of `units` in 26.6 at FreeType's 16.16 `xScale`, through the two steps above. */
function advance26_6AtScale(units: number, xScale: number): number {
  const advance16_16 = ftMulFix(1024 * units, xScale);
  return Math.floor((advance16_16 + 512) / 1024);
}

/**
 * A signed offset of `units` at `fontSizePx`, in px. FreeType scales a negative value as its
 * magnitude and negates it (`FT_MulFix`), which `glyphAdvance26_6` alone does not for a sign.
 */
export function glyphOffsetPx(units: number, unitsPerEm: number, fontSizePx: number): number {
  return (Math.sign(units) * glyphAdvance26_6(Math.abs(units), unitsPerEm, fontSizePx)) / FIXED_26_6_ONE;
}

/**
 * A `variation_opentype` dictionary: the value of each axis it names, under the axis tag as an
 * integer or under the axis name as a string. A number that the key's axis does not take is ignored.
 */
export type OpentypeCoordinates = ReadonlyMap<number | string, number>;

/** The embolden, the shear and the axis values of a `FontVariation`: absent is none. */
export type GlyphVariation = Pick<FontMetrics, 'embolden' | 'skew' | 'opentype'>;

/** Whether `opentype` names an axis value, so the face is drawn at a variable-font instance. */
export function isInstanced(opentype: OpentypeCoordinates | undefined): opentype is OpentypeCoordinates {
  return !!opentype?.size;
}

/** Whether the variation changes the glyph outline at all. */
function isGlyphVaried({ embolden = 0, skew = 0, opentype }: GlyphVariation): boolean {
  return embolden !== 0 || skew !== 0 || isInstanced(opentype);
}

/** The axis values as one string, in key order, so two dictionaries of one content share a key. */
export function opentypeKey(opentype: OpentypeCoordinates | undefined): string {
  return [...(opentype ?? [])]
    .map(([key, value]) => `${typeof key === 'number' ? key : JSON.stringify(key)}=${value}`)
    .sort()
    .join(',');
}

/** One string for a variation, with an absent embolden and skew equal to 0: the key of every cache that varies by it. */
export function variationKey({ embolden = 0, skew = 0, opentype }: GlyphVariation): string {
  return `${embolden}/${skew}/${opentypeKey(opentype)}`;
}

/**
 * Each wrapper holds its `opentype`, which keys the kept instances and kerning, so a `variation_opentype`
 * animation drops the wrapper read least recently past this count.
 */
const MAX_KEPT_VARIATIONS = 32;

/**
 * The wrappers of one face, by embolden, skew and axis values, then by outlines: one each, so a layout memoised on
 * `FontMetrics` identity keeps its hits.
 */
const variationsOf = perObject((_face: FontMetrics) =>
  recentlyRead<string, Map<FontMetrics['outlines'], FontMetrics>>(MAX_KEPT_VARIATIONS)
);

const newWrappersByOutlines = (): Map<FontMetrics['outlines'], FontMetrics> => new Map();

/** The face each wrapper of `withVariation` varies. Written only by `withVariation`, and collected with the wrapper. */
// eslint-disable-next-line no-restricted-syntax -- perObject builds from its key, and only withVariation knows the face below a wrapper.
const unvariedFaces = new WeakMap<FontMetrics, FontMetrics>();

/**
 * The face that the nearest wrapper of `withVariation` on the prototype chain of `metrics` varies,
 * else `metrics`. A wrapper over a fallback wrapper of an instance finds the face below the instance.
 */
function unvariedFaceOf(metrics: FontMetrics): FontMetrics {
  for (
    let face: FontMetrics | null = metrics;
    face;
    face = Object.getPrototypeOf(face) as FontMetrics | null
  ) {
    const unvaried = unvariedFaces.get(face);
    if (unvaried) return unvaried;
  }
  return metrics;
}

/**
 * The readers of a wrapper at the instance that `opentype` names on `outlines`. Each falls back to
 * the reader of `unvaried`, read at the call so that a live getter stays live.
 */
function instanceReaders(
  unvaried: FontMetrics,
  outlines: SfntOutlines,
  opentype: OpentypeCoordinates
): PropertyDescriptorMap {
  const glyphAt = (codePoint: number) => outlines.glyphIndex(codePoint, opentype);
  return {
    getGlyphKerning: {
      value: (left: LookupGlyph, right: LookupGlyph): PairKerning | null =>
        outlines.kerningAtInstance?.(left, right, opentype) ??
        unvaried.getGlyphKerning?.(left, right) ??
        null,
    },
    getInstanceAdvance26_6: {
      value: (glyph: KernGlyph, fontSizePx: number): number | null => {
        const index = glyph.glyph ?? glyphAt(glyph.char.codePointAt(0)!);
        return index === 0 ? null : (outlines.advanceAtInstance?.(index, fontSizePx, opentype) ?? null);
      },
    },
  };
}

/** The readers of a wrapper at the default instance: those of `unvaried`, so none of an instance below passes through. */
function defaultReaders(unvaried: FontMetrics): PropertyDescriptorMap {
  return {
    getGlyphKerning: { get: () => unvaried.getGlyphKerning },
    getInstanceAdvance26_6: { value: undefined },
  };
}

/**
 * `metrics` with a `FontVariation`'s `embolden`, `skew` and `opentype`, and the `outlines` its text
 * follows, read through the face for every other field: the face itself where neither changes it.
 * It is the only writer of the instance readers. A variation of a wrapper replaces its variation
 * and keeps its outlines, as a `FontVariation` over another does (`font.cpp:3120-3131`).
 */
export function withVariation<Metrics extends FontMetrics>(
  metrics: Metrics,
  {
    embolden = 0,
    skew = 0,
    opentype,
    outlines = metrics.outlines,
  }: GlyphVariation & Pick<FontMetrics, 'outlines'>
): Metrics {
  if (!outlines && !isGlyphVaried({ embolden, skew, opentype }) && !isGlyphVaried(metrics)) return metrics;
  const byOutlines = variationsOf(metrics)(variationKey({ embolden, skew, opentype }), newWrappersByOutlines);
  let wrapped = byOutlines.get(outlines);
  if (!wrapped) {
    const unvaried = unvariedFaceOf(metrics);
    const drawnOpentype = outlines ? drawnInstanceOf(outlines, opentype) : undefined;
    wrapped = Object.create(metrics, {
      embolden: { value: embolden },
      skew: { value: skew },
      opentype: { value: opentype },
      drawnOpentype: { value: drawnOpentype },
      ...(outlines !== undefined && { outlines: { value: outlines } }),
      ...(outlines && drawnOpentype
        ? instanceReaders(unvaried, outlines, drawnOpentype)
        : defaultReaders(unvaried)),
    }) as FontMetrics;
    unvariedFaces.set(wrapped, unvaried);
    byOutlines.set(outlines, wrapped);
  }
  return wrapped as Metrics;
}

/**
 * `opentype` where `outlines` draw it as an instance other than the default, else undefined. Every
 * instance reader of `outlines` answers null elsewhere, so the default readers stand there.
 */
function drawnInstanceOf(
  outlines: SfntOutlines,
  opentype: OpentypeCoordinates | undefined
): OpentypeCoordinates | undefined {
  return isInstanced(opentype) && outlines.drawsInstance?.(opentype) ? opentype : undefined;
}

/** `metrics` carrying `outlines`, keeping its own variation. */
export function withOutlines<Metrics extends FontMetrics>(
  metrics: Metrics,
  outlines: SfntOutlines
): Metrics & { readonly outlines: SfntOutlines } {
  return (
    metrics.outlines === outlines
      ? metrics
      : withVariation(metrics, {
          embolden: metrics.embolden,
          skew: metrics.skew,
          opentype: metrics.opentype,
          outlines,
        })
  ) as Metrics & { readonly outlines: SfntOutlines };
}

/** `face` and then its `fallbacks`: the order the shaper tries them in. */
export const fallbackChainOf = perObject((face: FontMetrics): readonly FontMetrics[] => [
  face,
  ...(face.fallbacks ?? []),
]);

/** `font.cpp:210-220`: the tallest face of the chain sets the height, whether or not a glyph draws in it. */
export function getFontChainHeightPx(face: FontMetrics, fontSizePx: number): number {
  const tallestPx = maxOf(
    fallbackChainOf(face).map(
      (entry) => getFontAscentPx(entry, fontSizePx) + getFontDescentPx(entry, fontSizePx)
    )
  );
  return tallestPx + (face.heightSpacingPx ?? 0);
}

/** The first face of the **Fallback chain** of `face` that has a glyph for `ch`, or null for none. */
export function firstFaceWithGlyph(face: FontMetrics, ch: string): FontMetrics | null {
  return fallbackChainOf(face).find((entry) => entry.hasGlyph(ch)) ?? null;
}

/** One wrapper per face and fallback list, so a layout memoised on the face keeps its hits. */
const fallbackWrappersOf = perObject((_face: FontMetrics) => new Map<string, FontMetrics>());

/**
 * `face` with `fallbacks` as the rest of its **Fallback chain**. A face in the list twice, or the
 * face itself, is tried once, where it first stands.
 */
export function withFallbacks<Metrics extends FontMetrics>(
  face: Metrics,
  fallbacks: readonly FontMetrics[]
): Metrics {
  if (fallbacks.length === 0) return face;
  const distinct = [...new Set(fallbacks)].filter((fallback) => fallback !== face);
  if (distinct.length === 0) return face;
  const byList = fallbackWrappersOf(face);
  const key = distinct.map(identityKey).join(',');
  let wrapped = byList.get(key);
  if (!wrapped) byList.set(key, (wrapped = Object.create(face, { fallbacks: { value: distinct } })));
  return wrapped as Metrics;
}

/**
 * The px an embolden adds to every advance: `embolden * size.x / 4096` with `size.x` in 26.6
 * (`text_server_adv.cpp:3238-3239`), so `embolden * fontSizePx / 64`.
 */
export function getFontExtraAdvancePx(embolden: number, fontSizePx: number): number {
  return (embolden * fontSizePx) / 64;
}

/** `getFontGlyphAdvancePx` plus the face's own embolden: the advance `get_char_size` reports for a `FontVariation`. */
export function getFontEmboldenedAdvancePx(metrics: FontMetrics, ch: string, fontSizePx: number): number {
  return (
    getFontGlyphAdvancePx(metrics, ch, fontSizePx) + getFontExtraAdvancePx(metrics.embolden ?? 0, fontSizePx)
  );
}

/**
 * The width of `tab_size` spaces, at least 1: `MAX(1, tab_size * (space width + SPACING_SPACE))`, a
 * TextEdit tab stop and a RichTextLabel tab stop or indent level. `SPACING_SPACE` is 0 for every loaded font.
 */
export function getFontTabWidthPx(metrics: FontMetrics, tabSize: number, fontSizePx: number): number {
  return Math.max(1, tabSize * getFontEmboldenedAdvancePx(metrics, ' ', fontSizePx));
}

/** One repeating stop of `getFontTabWidthPx`, or none: `tab_size <= 0` skips tab alignment. */
export function getFontTabStopsPx(metrics: FontMetrics, tabSize: number, fontSizePx: number): number[] {
  return tabSize <= 0 ? [] : [getFontTabWidthPx(metrics, tabSize, fontSizePx)];
}

/**
 * The px `FT_Outline_Embolden` grows an outline by: `strength = embolden * size.x / 16` in 26.6
 * (`text_server_adv.cpp:1314-1315`). The ink keeps its left and bottom edges and gains this much
 * at the right and top.
 */
export function getFontEmboldenGrowthPx(embolden: number, fontSizePx: number): number {
  return (embolden * fontSizePx) / 16;
}

/**
 * The strength Godot passes to `FT_Outline_Embolden`: `embolden * size.x / 16`, truncated, in 26.6
 * units, with `size.x` the font size in 26.6 (`text_server_adv.cpp:1314`). A float product, as
 * `embolden` is a `float`. `getFontEmboldenGrowthPx` is the same strength before the truncation.
 */
export function getFontEmboldenStrength(embolden: number, fontSizePx: number): number {
  return Math.trunc(Math.fround(Math.fround(embolden) * fontSizePx * FIXED_26_6_ONE) / 16);
}

/** A glyph of a kerning pair: its character, and the font glyph where the run shaping read one. */
export interface KernGlyph {
  readonly char: string;
  readonly glyph?: number;
}

/** The glyph a kerning lookup reads for `glyph`, or `cmapGlyph` of its character where the shaping read none. */
function lookupGlyphOf({ char, glyph }: KernGlyph, cmapGlyph: (codePoint: number) => number): LookupGlyph {
  const codePoint = char.codePointAt(0)!;
  return { glyph: glyph ?? cmapGlyph(codePoint), codePoint };
}

/**
 * The kerning of `a` and `b` scaled to `fontSizePx`: the `GPOS` kerning of a pair of glyphs, else
 * `metrics.getKerningAdjustmentUnits` of their characters. HarfBuzz positions a glyph in the 26.6
 * units of the size Godot's `hb_font` takes (`text_server_adv.cpp:1513`): a 1/64 pixel.
 */
export function getFontKerningAdjustmentPx(
  metrics: FontMetrics,
  a: KernGlyph,
  b: KernGlyph,
  fontSizePx: number
): number {
  const kerning = glyphKerning(metrics, a, b);
  const strike = faceStrikeSize(metrics, fontSizePx);
  if (strike) {
    const values = kerning ?? [{ units: metrics.getKerningAdjustmentUnits(a.char, b.char), deltaUnits: 0 }];
    return (pairKerning26_6(values, metrics.unitsPerEm, strike.xScale) / FIXED_26_6_ONE) * strike.scale;
  }
  if (kerning && !metrics.pxPerUnit)
    return (
      pairKerning26_6(kerning, metrics.unitsPerEm, getFontOutlineScale(metrics.unitsPerEm, fontSizePx)) /
      FIXED_26_6_ONE
    );
  const units = kerning ? kerningUnitsOf(kerning) : metrics.getKerningAdjustmentUnits(a.char, b.char);
  if (units === 0) return 0;
  return Math.round(unitsToPx(units, metrics, fontSizePx) * FIXED_26_6_ONE) / FIXED_26_6_ONE;
}

/**
 * The `GPOS` kerning of a pair of glyphs, or null where the face has no glyph kerning: the kerning of
 * the characters stands. At the default instance both glyphs come from the run shaping. At an
 * instance a glyph the shaping did not read is the glyph of its character there.
 */
function glyphKerning(metrics: FontMetrics, a: KernGlyph, b: KernGlyph): PairKerning | null {
  const kerningOf = metrics.getGlyphKerning;
  if (!kerningOf) return null;
  const { outlines, drawnOpentype } = metrics;
  if (outlines && drawnOpentype) {
    const glyphAt = (codePoint: number) => outlines.glyphIndex(codePoint, drawnOpentype);
    const left = lookupGlyphOf(a, glyphAt);
    const right = lookupGlyphOf(b, glyphAt);
    return left.glyph === 0 || right.glyph === 0 ? null : kerningOf(left, right);
  }
  if (a.glyph === undefined || b.glyph === undefined) return null;
  return kerningOf(
    { glyph: a.glyph, codePoint: a.char.codePointAt(0)! },
    { glyph: b.glyph, codePoint: b.char.codePointAt(0)! }
  );
}

/**
 * `kerning` in 26.6 at FreeType's 16.16 `xScale`, as HarfBuzz adds it to a glyph's advance: each value
 * record's own advance through `em_mult`, and its delta through `em_multf`, each rounded apart
 * (`OT/Layout/GPOS/ValueFormat.hh:108,140`, `hb-font.hh:1145-1148,1164-1166`).
 */
function pairKerning26_6(kerning: PairKerning, unitsPerEm: number, xScale16_16: number): number {
  const { xMult, xMultf } = harfBuzzScale(unitsPerEm, xScale16_16);
  let kerning26_6 = 0;
  for (const { units, deltaUnits } of kerning) {
    kerning26_6 += Math.floor((units * xMult + 32768) / FIXED_16_16_ONE);
    if (deltaUnits !== 0) kerning26_6 += roundHalfAwayFromZero(Math.fround(Math.fround(deltaUnits) * xMultf));
  }
  return kerning26_6;
}

/**
 * The 16.16 and the float multipliers of `hb_font_t` for FreeType's `x_scale`: `hb_ft_font_create`
 * sets the scale from it (`hb-ft.cc:1361-1363`), and `changed` derives both (`hb-font.hh:1145-1148`).
 */
function harfBuzzScale(unitsPerEm: number, xScale16_16: number): { xMult: number; xMultf: number } {
  const xScale = Math.floor((xScale16_16 * unitsPerEm + 32768) / FIXED_16_16_ONE);
  return {
    xMult: Math.trunc((xScale * FIXED_16_16_ONE) / unitsPerEm),
    xMultf: Math.fround(xScale / unitsPerEm),
  };
}

/** C's `roundf`: to the nearest whole number, a half away from zero. */
function roundHalfAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/** The design units of `kerning` with its deltas, for a face that scales by its own `pxPerUnit`. */
function kerningUnitsOf(kerning: PairKerning): number {
  let units = 0;
  for (const value of kerning) units += value.units + value.deltaUnits;
  return units;
}
