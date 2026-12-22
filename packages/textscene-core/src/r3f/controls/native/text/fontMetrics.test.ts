/**
 * The shared units-to-pixels quantisation of `fontMetrics.ts`, against the sources
 * Godot vendors (`thirdparty/freetype/src/base/ftobjs.c:3257-3320,3350-3361`,
 * `thirdparty/freetype/src/base/ftadvanc.c:52`, `thirdparty/harfbuzz/src/hb-ft.cc:519,523`,
 * `modules/text_server_adv/text_server_adv.cpp:6936`, `servers/text/text_server.h:172`).
 */
// Godot's `ThemeDB.fallback_font.get_char_size(c, 16).x` reports 15.125 for 'W' (1936
// units), 10.578125 for 'A' (1354) and 14.75 for 'M' (1888): each `ceil(units / 2) / 64`.
import { describe, expect, it } from 'vitest';
import type { LookupGlyph } from './autofit/openTypeGdef';
import { testBitmapMetrics } from './bitmapFontMetrics.testkit';
import {
  ftDivFix,
  ftMulDiv,
  fontUsesSubpixelPositioning,
  canvasGlyphPenXPx,
  getFontEmboldenedAdvancePx,
  getFontAscentPx,
  getFontRunGlyphAdvancePx,
  getFontKerningAdjustmentPx,
  getFontChainHeightPx,
  getFontDescentPx,
  getFontLinePitchPx,
  withFallbacks,
  withOutlines,
  type OpentypeCoordinates,
  type PairKerning,
  withVariation,
  type FontMetrics,
} from './fontMetrics';
import { OPEN_SANS_FONT_METRICS } from './openSansFontMetrics';

/** Open Sans SemiBold's scalars with an odd and an even advance, since only an odd one moves under 26.6 quantisation at size 16. */
const METRICS: FontMetrics = {
  hasGlyph: () => true,
  kind: 'bundled',
  unitsPerEm: 2048,
  ascent: 2189,
  descent: 600,
  getGlyphAdvanceUnits: (ch) => ({ A: 1354, l: 571, T: 1157 })[ch] ?? null,
  getKerningAdjustmentUnits: (a, b) => (a + b === 'AV' ? -256 : 0),
  averageAdvanceUnits: 1214,
};

describe('getFontRunGlyphAdvancePx of a character', () => {
  it('quantizes an ODD design-unit advance UP to the next 1/64 px, where a continuous scale would land between two', () => {
    // 'l', 571 units. x_scale is 0.5 in 16.16 at size 16, so the chain reduces
    // to ceil(571/2)/64 = 286/64 = 4.46875, the advance Godot reports, against a
    // continuous 571*16/2048 = 4.4609375.
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'l' }, 16)).toBe(4.46875);
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'T' }, 16)).toBe(9.046875);
  });

  it('leaves an EVEN design-unit advance exactly where a continuous scale puts it — there is nothing to round', () => {
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'A' }, 16)).toBe(10.578125);
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'A' }, 16)).toBe((1354 * 16) / 2048);
  });

  it('re-derives x_scale per size, so the same glyph quantizes differently at a different one', () => {
    // Size 18: x_scale 0.5625, 16.16 advance 779904, (779904 + 512) >> 10 =
    // 762 -> 11.90625, where a continuous scale gives 11.900390625.
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'A' }, 18)).toBe(762 / 64);
    // Size 32: x_scale is exactly 1.0, so the 26.6 advance is the design
    // units and the quantization is again a no-op.
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'A' }, 32)).toBe(1354 / 64);
  });

  it('falls back to averageAdvanceUnits — through the SAME quantization — for a character the font has no glyph for', () => {
    // 1214 units, even: ceil(1214/2)/64 = 607/64 = 9.484375.
    expect(getFontRunGlyphAdvancePx(METRICS, { char: 'Ω' }, 16)).toBe(9.484375);
  });

  it('collapses an advance finer than the 26.6 grid to zero, and both roundings are half UP', () => {
    const hairline: FontMetrics = { ...METRICS, getGlyphAdvanceUnits: () => 1 };
    // 1 design unit at size 16 is 1/2048 em = exactly half of 1/64 px, and
    // both FT_MulFix and hb-ft's shift round half up, so it lifts to 1/64
    // rather than vanishing.
    expect(getFontRunGlyphAdvancePx(hairline, { char: 'A' }, 16)).toBe(1 / 64);
    // At size 1 the same unit is 1/2048 px, well under half the grid step, so
    // FreeType reports zero: the grid is the engine's, not an approximation.
    expect(getFontRunGlyphAdvancePx(hairline, { char: 'A' }, 1)).toBe(0);
    expect(getFontRunGlyphAdvancePx({ ...METRICS, getGlyphAdvanceUnits: () => 0 }, { char: 'A' }, 16)).toBe(
      0
    );
  });
});

describe('fontUsesSubpixelPositioning', () => {
  it('is true at and below SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE — every Godot theme default sits here', () => {
    expect(fontUsesSubpixelPositioning(16, {})).toBe(true);
    expect(fontUsesSubpixelPositioning(20, {})).toBe(true);
  });

  it('is false above it, which is where Godot starts rounding advances to whole pixels', () => {
    expect(fontUsesSubpixelPositioning(21, {})).toBe(false);
    expect(fontUsesSubpixelPositioning(28, {})).toBe(false);
  });

  it("is true for a FRACTIONAL size at any magnitude — Godot's own int64_t size API cannot express one, and `scale != 1.0` is the branch it would take", () => {
    expect(fontUsesSubpixelPositioning(28.5, {})).toBe(true);
  });
});

// `get_char_size(ch, size).x` of Godot 4.6.3's fallback font, plain and under a `variation_embolden` of 1.
const CHAR_WIDTHS = [
  { ch: ' ', size: 16, plain: 4.15625, emboldened: 4.40625 },
  { ch: ' ', size: 20, plain: 5.203125, emboldened: 5.515625 },
  { ch: ' ', size: 21, plain: 5, emboldened: 6 },
  { ch: ' ', size: 24, plain: 6, emboldened: 7 },
  { ch: ' ', size: 32, plain: 8, emboldened: 9 },
  { ch: '…', size: 20, plain: 16.328125, emboldened: 16.640625 },
  { ch: '…', size: 21, plain: 17, emboldened: 17 },
  { ch: '…', size: 32, plain: 26, emboldened: 27 },
];

describe('getFontEmboldenedAdvancePx', () => {
  it.each(CHAR_WIDTHS)('gives "$ch" at $size px the width Godot gives it', (width) => {
    const { ch, size, plain, emboldened } = width;
    const bold = withVariation(OPEN_SANS_FONT_METRICS, { embolden: 1 });

    expect(getFontEmboldenedAdvancePx(OPEN_SANS_FONT_METRICS, ch, size)).toBe(plain);
    expect(getFontEmboldenedAdvancePx(bold, ch, size)).toBe(emboldened);
  });

  it('keeps the fraction of a face scaled off its own size (text_server_adv.cpp:3282)', () => {
    const scaled: FontMetrics = { ...METRICS, getGlyphAdvanceUnits: () => 7, pxPerUnit: () => 1.5 };
    expect(getFontEmboldenedAdvancePx(scaled, 'A', 24)).toBe(10.5);
  });
});

describe('canvasGlyphPenXPx', () => {
  it('floors the pen to a whole pixel above 20 px', () => {
    expect(canvasGlyphPenXPx(680.6, 28, {})).toBe(680);
    expect(canvasGlyphPenXPx(10.99, 21, {})).toBe(10);
  });

  it('rounds the pen to a half pixel, a quarter early, from 17 to 20 px', () => {
    expect(canvasGlyphPenXPx(10.2, 20, {})).toBe(10);
    expect(canvasGlyphPenXPx(10.3, 20, {})).toBe(10.5);
    expect(canvasGlyphPenXPx(10.8, 17, {})).toBe(11);
  });

  it('rounds the pen to a quarter pixel, an eighth early, at 16 px and below', () => {
    expect(canvasGlyphPenXPx(10.6, 16, {})).toBe(10.5);
    expect(canvasGlyphPenXPx(10.65, 16, {})).toBe(10.75);
  });

  it('keeps the pen of a fractional size, which skips the floor as `scale != 1.0`', () => {
    expect(canvasGlyphPenXPx(10.6, 28.5, {})).toBe(10.6);
  });

  it('keeps the pen of a face scaled off its own size, which skips the floor as `scale != 1.0`', () => {
    expect(canvasGlyphPenXPx(10.6, 28, { pxPerUnit: () => 2 })).toBe(10.6);
  });
});

describe('getFontAscentPx / getFontLinePitchPx', () => {
  it('ceils ascent and descent to whole pixels INDEPENDENTLY before summing', () => {
    expect(getFontAscentPx(METRICS, 16)).toBe(18);
    // ceil(2189*16/2048) + ceil(600*16/2048) + 3 = 18 + 5 + 3.
    expect(getFontLinePitchPx(METRICS, 16, 3)).toBe(26);
    // The same at 28, the size the composition fixture's heading uses:
    // ceil(29.93) + ceil(8.20) = 30 + 9.
    expect(getFontLinePitchPx(METRICS, 28, 0)).toBe(39);
  });

  it('scales the descent of a fixed-size font with no round, as its ascent (`text_server_adv.cpp:2941-2943`)', () => {
    // 4 px at the fixed size 16, drawn at 13.
    expect(getFontDescentPx(testBitmapMetrics(), 13)).toBe(3.25);
  });

  it('sums the height of a fixed-size font with no ceiling, as `Font::get_height` does (`font.cpp:217`)', () => {
    expect(getFontChainHeightPx(testBitmapMetrics(), 13)).toBe(16.25);
  });
});

describe('getFontKerningAdjustmentPx', () => {
  it('scales a pair adjustment to the target size', () => {
    expect(getFontKerningAdjustmentPx(METRICS, { char: 'A' }, { char: 'V' }, 16)).toBe(-2);
  });

  it('short-circuits to 0 for a pair the font has no entry for', () => {
    expect(getFontKerningAdjustmentPx(METRICS, { char: 'A' }, { char: 'A' }, 16)).toBe(0);
  });

  it('takes the glyph kerning of a pair of shaped glyphs', () => {
    const face: FontMetrics = { ...METRICS, getGlyphKerning: () => [{ units: -128, deltaUnits: 0 }] };
    expect(getFontKerningAdjustmentPx(face, { char: 'A', glyph: 36 }, { char: 'V', glyph: 57 }, 16)).toBe(-1);
  });

  // HarfBuzz applies the legacy `kern` table to a font whose `GPOS` has no pair kerning.
  it('keeps the kerning of the characters where the face reads no glyph kerning', () => {
    const face: FontMetrics = { ...METRICS, getGlyphKerning: () => null };
    expect(getFontKerningAdjustmentPx(face, { char: 'A', glyph: 36 }, { char: 'V', glyph: 57 }, 16)).toBe(-2);
  });
});

describe('getFontKerningAdjustmentPx of a GPOS kerning', () => {
  const kernedPx = (kerning: PairKerning) =>
    getFontKerningAdjustmentPx(
      { ...METRICS, unitsPerEm: 1000, getGlyphKerning: () => kerning },
      { char: 'L', glyph: 1 },
      { char: 'T', glyph: 2 },
      16
    ) * 64;

  // At 16 px and 1000 units per em: x_scale 1024, x_mult (1024 << 16) / 1000 = 67108, x_multf 1.024.
  it('rounds the own advance and the delta of a value record apart, as HarfBuzz adds them', () => {
    // em_mult(-110) = (-110 * 67108 + 32768) >> 16 = -113, and roundf(55 * 1.024) = 56: -57, where
    // the sum -55 rounds once to -56.
    expect(kernedPx([{ units: -110, deltaUnits: 55 }])).toBe(-57);
  });

  it('rounds each value record apart', () => {
    // em_mult(1) = (67108 + 32768) >> 16 = 1 for each record.
    expect(
      kernedPx([
        { units: 1, deltaUnits: 0 },
        { units: 1, deltaUnits: 0 },
      ])
    ).toBe(2);
    // roundf(0.5 * 1.024) = 1 for each record, where the sum 1 rounds to 1.
    expect(
      kernedPx([
        { units: 0, deltaUnits: 0.5 },
        { units: 0, deltaUnits: 0.5 },
      ])
    ).toBe(2);
  });

  it('rounds a negative delta half away from zero, as roundf does', () => {
    // -0.48828125 * 1.024 = -0.5 lands on -1, where Math.round gives -0.
    expect(kernedPx([{ units: 0, deltaUnits: -0.48828125 }])).toBe(-1);
  });

  it('gives no kerning for no value record', () => {
    expect(kernedPx([])).toBe(0);
  });
});

describe('withVariation', () => {
  it('keeps the outlines of each font apart for one face and one variation', () => {
    const a = { glyphIndex: () => 1, glyphContours: () => null };
    const b = { glyphIndex: () => 2, glyphContours: () => null };

    expect(withVariation(METRICS, { embolden: 1, outlines: a }).outlines).toBe(a);
    expect(withVariation(METRICS, { embolden: 1, outlines: b }).outlines).toBe(b);
  });

  it('is the face itself with no embolden and no skew', () => {
    expect(withVariation(METRICS, {})).toBe(METRICS);
    expect(withVariation(METRICS, { embolden: 0, skew: 0 })).toBe(METRICS);
  });

  it('sets the embolden and the skew, and reads everything else through the face', () => {
    const varied = withVariation(METRICS, { embolden: 1.2, skew: 0.2 });
    expect([varied.embolden, varied.skew]).toEqual([1.2, 0.2]);
    expect(varied.getGlyphAdvanceUnits('A')).toBe(METRICS.getGlyphAdvanceUnits('A'));
    expect(varied.unitsPerEm).toBe(METRICS.unitsPerEm);
  });

  // The face of a RichTextLabel `[img]` drops the embolden of a project font without outlines.
  it('drops the embolden and the skew of a face without outlines under an empty variation', () => {
    const varied = withVariation(METRICS, { embolden: 1.2, skew: 0.2 });
    const plain = withVariation(varied, {});
    expect([plain.embolden, plain.skew]).toEqual([0, 0]);
  });

  it('keeps an embolden and a skew apart: a skew alone leaves the embolden at 0', () => {
    expect(withVariation(METRICS, { skew: 0.2 }).embolden).toBe(0);
  });

  it('returns one object per face, embolden and skew, so a layout memoised on it keeps its hits', () => {
    expect(withVariation(METRICS, { embolden: 1.2 })).toBe(withVariation(METRICS, { embolden: 1.2 }));
    expect(withVariation(METRICS, { embolden: 1.2 })).not.toBe(withVariation(METRICS, { skew: 1.2 }));
  });

  // An animation of `variation_opentype` steps through axis values without end.
  it('drops the wrapper read least recently once an animation steps through many variations', () => {
    const first = withVariation(METRICS, { embolden: 0.5 });
    for (let step = 1; step <= 1000; step++) withVariation(METRICS, { embolden: 0.5 + step / 1000 });
    expect(withVariation(METRICS, { embolden: 0.5 })).not.toBe(first);
  });
});

describe('withVariation at a variable-font instance', () => {
  const WGHT = 0x77676874;
  const BOLD = new Map([[WGHT, 700]]);
  const REGULAR = new Map([[WGHT, 400]]);
  /** At the font's units per em, a kerning in px equals the kerning in design units. */
  const UNIT_SIZE_PX = METRICS.unitsPerEm;
  /**
   * Outlines whose default instance is wght 400, with A at glyph 1, V at glyph 2 and no glyph for any
   * other character. Like the real outlines, they kern nothing at the default instance.
   */
  const glyphIndex = (codePoint: number) => ({ A: 1, V: 2 })[String.fromCodePoint(codePoint)] ?? 0;
  const drawsInstance = (opentype: OpentypeCoordinates) => opentype.get(WGHT) !== 400;
  const variableOutlines = {
    glyphIndex,
    glyphContours: () => null,
    drawsInstance,
    kerningAtInstance: (left: LookupGlyph, right: LookupGlyph, opentype: OpentypeCoordinates) =>
      !drawsInstance(opentype) || left.glyph === 0 || right.glyph === 0
        ? null
        : [{ units: left.glyph * 10 + right.glyph, deltaUnits: 0 }],
    advanceAtInstance: (glyph: number, fontSizePx: number, opentype: OpentypeCoordinates) =>
      drawsInstance(opentype) ? glyph * 64 + fontSizePx : null,
  };
  const SHAPED_A: LookupGlyph = { glyph: 1, codePoint: 0x41 };
  const SHAPED_V: LookupGlyph = { glyph: 2, codePoint: 0x56 };
  const kerningPx = (face: FontMetrics, a: string, b: string) =>
    getFontKerningAdjustmentPx(face, { char: a }, { char: b }, UNIT_SIZE_PX);

  it('kerns a pair by the GPOS kerning of the instance', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(kerningPx(face, 'A', 'V')).toBe(12);
  });

  it('keeps the kerning of the face for a character the font has no glyph for', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(kerningPx(face, 'A', 'x')).toBe(0);
  });

  it('draws axis values at the default instance as the font itself, with its own kerning', () => {
    const face = withVariation(METRICS, { opentype: REGULAR, outlines: variableOutlines });
    expect(face.drawnOpentype).toBeUndefined();
    expect(kerningPx(face, 'A', 'V')).toBe(-256);
  });

  // A TextMesh reads its outlines apart from its metrics, so a face may first settle without them.
  it('keeps the axis values of a face without outlines, so outlines added later draw the instance', () => {
    const settled = withVariation(METRICS, { opentype: BOLD, outlines: null });
    expect(kerningPx(withOutlines(settled, variableOutlines), 'A', 'V')).toBe(12);
  });

  // A `FontVariation` over another finds its face at its own axis values (`font.cpp:3120-3131`), as
  // the bold that the default theme makes of a project font does (`default_theme.cpp:1393-1394`).
  it('drops the instance under a variation of its own that sets no axis', () => {
    const atInstance = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    const bold = withVariation(atInstance, { embolden: 1.2 });
    expect(bold.drawnOpentype).toBeUndefined();
    expect(kerningPx(bold, 'A', 'V')).toBe(-256);
  });

  it('draws the axis values of an instance other than the default', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(face.drawnOpentype).toBe(BOLD);
  });

  it('answers the glyph kerning of the instance from its own reader', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(face.getGlyphKerning?.(SHAPED_A, SHAPED_V)).toEqual([{ units: 12, deltaUnits: 0 }]);
  });

  it('answers no glyph kerning where the instance kerns nothing and the face reads none', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(face.getGlyphKerning?.(SHAPED_A, { glyph: 0, codePoint: 0x78 })).toBeNull();
  });

  it('answers the advance of the instance for a character and for a shaped glyph', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(face.getInstanceAdvance26_6?.({ char: 'V' }, 16)).toBe(2 * 64 + 16);
    expect(face.getInstanceAdvance26_6?.({ char: 'V', glyph: 7 }, 16)).toBe(7 * 64 + 16);
  });

  it('answers no advance of the instance for a character the font has no glyph for', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    expect(face.getInstanceAdvance26_6?.({ char: 'x' }, 16)).toBeNull();
  });

  it('kerns a pair with one shaped glyph by that glyph and the glyph of the instance for the other', () => {
    const face = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    const kerning = getFontKerningAdjustmentPx(face, { char: 'A', glyph: 5 }, { char: 'V' }, UNIT_SIZE_PX);
    expect(kerning).toBe(52);
  });

  it('answers for the default instance under a wrapper with outlines and no axis value', () => {
    const atInstance = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    const plain = withVariation(atInstance, {});
    expect(kerningPx(plain, 'A', 'V')).toBe(-256);
    expect(plain.getGlyphKerning).toBeUndefined();
    expect(plain.getInstanceAdvance26_6).toBeUndefined();
  });

  // The bold of a project font with fallbacks wraps the fallback wrapper of the face at its instance.
  it('answers for the default instance under a variation of a fallback wrapper of an instance', () => {
    const atInstance = withVariation(METRICS, { opentype: BOLD, outlines: variableOutlines });
    const bold = withVariation(withFallbacks(atInstance, [{ ...METRICS }]), { embolden: 1.2 });
    expect(kerningPx(bold, 'A', 'V')).toBe(-256);
    expect(bold.getGlyphKerning).toBeUndefined();
    expect(bold.getInstanceAdvance26_6).toBeUndefined();
  });
});

describe('ftMulDiv', () => {
  it('rounds half up on the magnitude and signs the quotient', () => {
    expect(ftMulDiv(3, 5, 2)).toBe(8);
    expect(ftMulDiv(-3, 5, 2)).toBe(-8);
    expect(ftMulDiv(-3, -5, 2)).toBe(8);
  });

  it('gives the largest 32-bit magnitude for a zero divisor, signed by the product', () => {
    expect(ftMulDiv(3, 5, 0)).toBe(0x7fffffff);
    expect(ftMulDiv(-3, 5, 0)).toBe(-0x7fffffff);
  });
});

describe('ftDivFix', () => {
  it('rounds the quotient half up on the magnitude', () => {
    expect(ftDivFix(1, 3)).toBe(21845);
    expect(ftDivFix(-1, 3)).toBe(-21845);
  });

  it('gives the largest 32-bit magnitude for a zero divisor, signed by the dividend', () => {
    expect(ftDivFix(5, 0)).toBe(0x7fffffff);
    expect(ftDivFix(-5, 0)).toBe(-0x7fffffff);
  });
});

describe('withOutlines', () => {
  const outlines = { glyphIndex: () => 1, glyphContours: () => null };

  it('carries the outlines on a plain face, and keeps the face as the prototype', () => {
    const face = withOutlines(METRICS, outlines);

    expect(face.outlines).toBe(outlines);
    expect(face.unitsPerEm).toBe(METRICS.unitsPerEm);
    expect(face.embolden).toBe(0);
  });

  it('keeps the embolden and skew of a varied face', () => {
    const face = withOutlines(withVariation(METRICS, { embolden: 1.2, skew: 0.3 }), outlines);

    expect(face).toMatchObject({ embolden: 1.2, skew: 0.3 });
  });

  it('answers one face for one set of outlines, and the face itself once it carries them', () => {
    const face = withOutlines(METRICS, outlines);

    expect(withOutlines(METRICS, outlines)).toBe(face);
    expect(withOutlines(face, outlines)).toBe(face);
  });
});
