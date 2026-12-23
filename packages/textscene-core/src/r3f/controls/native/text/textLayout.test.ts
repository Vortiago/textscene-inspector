/**
 * Each expected width is hand-derived from the `hmtx` advance of the vendored font,
 * not from the algorithm under test. A plain `units * 16/2048` is used only for even advances, where 26.6 quantisation lands on
 * the same number. The last suite pins where the two diverge against real Godot advances.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  hasFiniteWidth,
  isForcedZeroWidth,
  shapeParagraphs,
  shapeText,
  shapedTextSizeWidthPx,
  soloLineLayout,
  wrapParagraphs,
} from './textLayout';
import { OPEN_SANS_METRICS } from './openSansMetrics';
import { withVariation, type FontMetrics } from './fontMetrics';
import { OPEN_SANS_FONT_METRICS } from './openSansFontMetrics';
import type { CanvasFontMetrics } from './runtimeFontMetrics';
import { fixtureSfnt } from './sfntOutlines.testkit';
import { sfntFace } from './sfntFace.testkit';
import { glyphsOf, unshapedFace } from './textLayout.testkit';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import type { EnumValue } from '../../../../godot/classdb/enumNames.js';

/** Every line's rendered text, in order. */
function lineTexts(
  text: string,
  boxWidthPx: number,
  autowrapMode: EnumValue<typeof AutowrapMode>,
  fontSizePx = 16
): string[] {
  return shapeText(text, { fontSizePx, boxWidthPx, autowrapMode, lineSpacingPx: 3 }).lines.map((l) => l.text);
}

// Break flags per autowrap mode come from `Label::_shape()` (scene/gui/label.cpp, ~209-225), ORed
// with the default trims (scene/gui/label.h:45). The break algorithm is the scalar-width
// `shaped_text_get_line_breaks()` (servers/text/text_server.cpp, ~1024-1209).
describe('shapeText — autowrap OFF', () => {
  it('never soft-wraps, however narrow the box', () => {
    expect(lineTexts('AAAA BBBB CCCC', 5, AutowrapMode.AUTOWRAP_OFF)).toEqual(['AAAA BBBB CCCC']);
  });

  it('still breaks on an explicit newline (Label always paragraph-splits on it)', () => {
    expect(lineTexts('AAAA\nBBBB', 0, AutowrapMode.AUTOWRAP_OFF)).toEqual(['AAAA', 'BBBB']);
  });
});

describe('shapeText — autowrap ARBITRARY (BREAK_GRAPHEME_BOUND)', () => {
  it('wraps at any glyph boundary, irrespective of word count', () => {
    // 'A' hmtx advance width 1354 design units, unitsPerEm 2048 -> 1354*16/2048
    // = 10.578125 px/glyph at size 16. width 50 fits 4 (42.3125px) but not 5
    // (52.890625px) -> 4,4,2.
    expect(lineTexts('AAAAAAAAAA', 50, AutowrapMode.AUTOWRAP_ARBITRARY)).toEqual(['AAAA', 'AAAA', 'AA']);
  });
});

describe('shapeText — autowrap WORD (BREAK_WORD_BOUND, no BREAK_ADAPTIVE)', () => {
  it('breaks only at spaces — an over-wide word overflows instead of splitting', () => {
    // No BREAK_ADAPTIVE fallback: since 'internationalization' never contains a
    // space, no safe break exists inside it, so it rides past the 60px box
    // whole rather than breaking mid-word (that is WORD_SMART's job, below).
    expect(lineTexts('short internationalization word', 60, AutowrapMode.AUTOWRAP_WORD)).toEqual([
      'short',
      'internationalization',
      'word',
    ]);
  });
});

// BREAK_ADAPTIVE is live only while `wordCount` is zero on the line (text_server.cpp:1174-1176).
describe('shapeText — autowrap WORD_SMART (BREAK_WORD_BOUND | BREAK_ADAPTIVE | BREAK_MANDATORY)', () => {
  it('breaks at the word boundary that keeps every line under the box width', () => {
    // AAAA=42.667, ' '=4.190, BBBB=42.667 -> "AAAA BBBB"=89.52 (<90) but the
    // trailing space of the NEXT word's lookahead pushes over 90 first.
    expect(lineTexts('AAAA BBBB CCCC', 90, AutowrapMode.AUTOWRAP_WORD_SMART)).toEqual(['AAAA', 'BBBB CCCC']);
  });

  it('falls back to BREAK_ADAPTIVE mid-word only while no word has fit yet on the line', () => {
    expect(lineTexts('short internationalization word', 60, AutowrapMode.AUTOWRAP_WORD_SMART)).toEqual([
      'short',
      'interna',
      'tionaliz',
      'ation',
      'word',
    ]);
  });

  it('trims the edge space at a soft break from the emitted line, per Label.h:45 defaults', () => {
    const lines = shapeText('AAAA BBBB CCCC', {
      fontSizePx: 16,
      boxWidthPx: 90,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      lineSpacingPx: 3,
    }).lines;
    expect(lines[0]!.text.endsWith(' ')).toBe(false);
    expect(lines[0]!.text.startsWith(' ')).toBe(false);
  });

  it("but the trimmed space's advance still counted toward the width that decided the break", () => {
    // Pinned at 90, the width where Godot was measured to break, which holds only if the space's
    // advance counts. Without it, "AAAA B" (57.52) stays under 90 and "BBBB" joins line 1.
    expect(lineTexts('AAAA BBBB CCCC', 90, AutowrapMode.AUTOWRAP_WORD_SMART)).toEqual(['AAAA', 'BBBB CCCC']);
  });
});

describe('shapeText — uppercase transform', () => {
  it('shapes the UPPERCASED string, not the source casing', () => {
    const layout = shapeText('abc', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      uppercase: true,
      lineSpacingPx: 3,
    });
    expect(layout.lines[0]!.text).toBe('ABC');
    expect(layout.lines[0]!.glyphs.map((g) => g.char)).toEqual(['A', 'B', 'C']);
  });

  it('leaves the string as-is when uppercase is not requested', () => {
    const layout = shapeText('abc', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.lines[0]!.text).toBe('abc');
  });
});

describe('shapeText — glyph pen positions', () => {
  it('places the first glyph at x=0 and advances by exactly its own advance', () => {
    const layout = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    const [a, b] = layout.lines[0]!.glyphs;
    expect(a!.x).toBe(0);
    expect(b!.x).toBeCloseTo(a!.advance, 10);
    // 'A' hmtx advance width 1354 design units, unitsPerEm 2048 -> 1354*16/2048.
    expect(a!.advance).toBeCloseTo((1354 * 16) / 2048, 10);
  });
});

describe('shapeText — a character outside ASCII and Latin-1', () => {
  // U+03A9 OMEGA stands in for any code point of the font.
  const omegaLayout = (fontMetrics: FontMetrics) =>
    shapeText('AΩB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      fontMetrics,
    });

  it('advances the pen by the hmtx advance of its glyph, 1605 units, which the baked tables read', () => {
    const [, omega] = omegaLayout(OPEN_SANS_FONT_METRICS).lines[0]!.glyphs;
    expect(omega!.advance).toBe(12.546875);
  });

  it('advances the pen by the same hmtx advance where the face shapes no run', () => {
    const [, omega] = omegaLayout({ ...OPEN_SANS_FONT_METRICS, shaping: undefined }).lines[0]!.glyphs;
    expect(omega!.advance).toBe(12.546875);
  });

  it(
    "advances the pen by the font's own OS/2 xAvgCharWidth fallback where the face reads no advance " +
      '(9.484375px at size 16: 1214 * 16/2048), rather than collapsing to a zero-width gap',
    () => {
      const faceWithoutOmegaAdvance: FontMetrics = {
        ...OPEN_SANS_FONT_METRICS,
        shaping: undefined,
        getGlyphAdvanceUnits: (ch) => (ch === 'Ω' ? null : OPEN_SANS_FONT_METRICS.getGlyphAdvanceUnits(ch)),
      };
      const [a, omega, b] = omegaLayout(faceWithoutOmegaAdvance).lines[0]!.glyphs;
      expect(omega!.advance).toBeCloseTo(9.484375, 10);
      // The fallback advance joins the running sum like a read one.
      expect(b!.x).toBeCloseTo(a!.advance + omega!.advance, 10);
    }
  );
});

describe('shapeText — a character no font of the chain has (text_server_adv.cpp:6835-6890)', () => {
  // Godot asks the host for a system font only while `allow_system_fallback` is on
  // (`:6820`, default true). The previewer has no host fonts, so `_find_sys_font_for_text`
  // finds nothing and `preserve_invalid` (default true, `text_server_adv.h:539`) draws a box.
  const FACE_WITHOUT_CJK: FontMetrics = { ...OPEN_SANS_FONT_METRICS, hasGlyph: (ch) => ch !== '一' };
  const shapeCjk = (fontMetrics: FontMetrics) =>
    shapeText('A一', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      fontMetrics,
    }).lines[0]!.glyphs[1]!;

  it('draws a hex-code box for a character past the last fallback', () => {
    const missing = shapeCjk({ ...FACE_WITHOUT_CJK, fallbacks: [FACE_WITHOUT_CJK] });
    // hexCodeBoxAdvanceSize(16, 0x4e00).x: cell 1 px, two bytes, (4 + 3 * 2 + 1 + 1) * 1.
    expect(missing.advance).toBe(12);
    expect(missing.controlCodepoint).toBe(0x4e00);
  });

  it('draws a hex-code box for a character a face with no fallbacks lacks', () => {
    expect(shapeCjk(FACE_WITHOUT_CJK).controlCodepoint).toBe(0x4e00);
  });

  // A notdef glyph of a character that is neither blank nor graphic counts as valid, so no fallback
  // runs and it keeps no advance (`text_server_adv.cpp:7106-7108`, `:7060`). U+0378 is unassigned.
  const shapeUnassigned = (preserveControl: boolean) =>
    shapeText('B\u0378C', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      fontMetrics: { ...OPEN_SANS_FONT_METRICS, hasGlyph: (ch) => ch !== '\u0378' },
      preserveControl,
    }).lines[0]!.glyphs[1]!;

  it('gives an unassigned code point the face lacks no advance and no hex-code box', () => {
    const unassigned = shapeUnassigned(false);
    expect([unassigned.advance, unassigned.controlCodepoint]).toEqual([0, undefined]);
  });

  // With `preserve_control`, only a line break counts as valid (`:7104`), so the box draws.
  it('draws a hex-code box for an unassigned code point under preserveControl', () => {
    expect(shapeUnassigned(true).controlCodepoint).toBe(0x0378);
  });
});

describe('isForcedZeroWidth (text_server_adv.cpp:7052)', () => {
  const FORMAT_CHARACTERS = [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];

  it('is each space of no width and joiner, and no mark of direction', () => {
    const codePoints = [0x200a, ...FORMAT_CHARACTERS, 0x200e];
    expect(codePoints.filter((cp) => isForcedZeroWidth(cp, false))).toEqual(FORMAT_CHARACTERS);
  });

  it('leaves out the joiners where the holder keeps controls', () => {
    expect(FORMAT_CHARACTERS.filter((cp) => isForcedZeroWidth(cp, true))).toEqual([0x200b, 0xfeff]);
  });

  it.each([false, true])(
    'is no letter, tab, control or unassigned character at preserveControl %s',
    (kept) => {
      expect([0x41, 0x09, 0x01, 0x0378].filter((cp) => isForcedZeroWidth(cp, kept))).toEqual([]);
    }
  );
});

describe('shapeText — the ascent and descent of a line with a hex-code box (text_server_adv.cpp:6891-6892)', () => {
  /** A 2048-unit face at ascent 18 px and descent 6 px at 24 px, which lacks `一`. */
  const SHORT_FACE: FontMetrics = {
    kind: 'canvas',
    unitsPerEm: 2048,
    ascent: 1536,
    descent: 512,
    hasGlyph: (ch) => ch !== '一',
    getGlyphAdvanceUnits: () => 1024,
    getKerningAdjustmentUnits: () => 0,
    averageAdvanceUnits: 1024,
  };
  const lineOf = (text: string) =>
    shapeText(text, {
      fontSizePx: 24,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetrics: SHORT_FACE,
    }).lines[0]!;

  it('grows the ascent to 0.85 of the 30 px box', () => {
    expect(lineOf('A一').ascentPx).toBe(25.5);
  });

  it('keeps the descent of the face, deeper than 0.15 of the box', () => {
    expect(lineOf('A一').descentPx).toBe(6);
  });

  it('keeps the ascent of the face on a line with no box', () => {
    expect(lineOf('AA').ascentPx).toBe(18);
  });
});

describe('shapeText — preserveControl / control characters (text_server_adv.cpp:6844-6907, char_utils.h:117-118 is_control)', () => {
  // U+0001 START OF HEADING is `is_control` (<=0x001F) and neither tab nor linebreak.
  const CONTROL = '';

  it('without preserveControl (the default), a control character contributes ZERO width and no ink -- Godot drops it entirely (no Glyph pushed absent preserve_invalid/preserve_control, :6844)', () => {
    const layout = shapeText(`A${CONTROL}B`, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    const [a, control, b] = layout.lines[0]!.glyphs;
    expect(control!.advance).toBe(0);
    expect(control!.controlCodepoint).toBeUndefined();
    expect(b!.x).toBeCloseTo(a!.advance, 10);
  });

  it('with preserveControl, a control character advances by the hex-code-box width and carries its own codepoint', () => {
    const layout = shapeText(`A${CONTROL}B`, {
      fontSizePx: 15,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      preserveControl: true,
    });
    const [a, control, b] = layout.lines[0]!.glyphs;
    // hexCodeBoxAdvanceSize(15, 1).x = (4+3*1+0+1)*1 = 8 (hexCodeBox.test.ts's own worked example).
    expect(control!.advance).toBe(8);
    expect(control!.controlCodepoint).toBe(0x0001);
    expect(b!.x).toBeCloseTo(a!.advance + 8, 10);
  });

  it('preserveControl leaves tab and hard-break characters alone -- both are already handled before is_control is ever consulted', () => {
    const layout = shapeText('A\tB\nC', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      preserveControl: true,
    });
    const tab = layout.lines[0]!.glyphs[1]!;
    expect(tab.controlCodepoint).toBeUndefined();
    // The hard break starts a new line and is never emitted as a glyph at all.
    expect(layout.lines).toHaveLength(2);
  });
});

describe('shapeText — kerning plumbing', () => {
  // The vendored font has no kern pairs, so a synthetic pair injected into the exported metrics
  // exercises the kerning path.
  afterEach(() => {
    delete OPEN_SANS_METRICS.kerning.AB;
  });

  it('folds a kerning adjustment for an adjacent pair into the pen advance', () => {
    // -256 design units @ unitsPerEm 2048 -> -256*16/2048 = -2px at size 16.
    OPEN_SANS_METRICS.kerning.AB = -256;
    const layout = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    const [a, b] = layout.lines[0]!.glyphs;
    const bareAdvance = (1354 * 16) / 2048;
    expect(a!.advance).toBeCloseTo(bareAdvance - 2, 10);
    expect(b!.x).toBeCloseTo(bareAdvance - 2, 10);
  });
});

describe('shapeText — fontSizePxAt (per-character size override)', () => {
  it('advances each character by ITS OWN resolved size, not the flat fontSizePx', () => {
    // 'A' is 1354 units at 2048/em. At 16 px the fixed-point chain lands on 1354*16/2048 = 677/64.
    // At 18 px the 16.16 advance is 779904, and (779904 + 512) >> 10 = 762 gives 762/64 = 11.90625,
    // against a continuous 11.900390625.
    const layout = shapeText('AA', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontSizePxAt: (i) => (i === 0 ? 16 : 18),
      lineSpacingPx: 3,
    });
    const [a0, a1] = layout.lines[0]!.glyphs;
    expect(a0!.advance).toBeCloseTo((1354 * 16) / 2048, 10);
    expect(a1!.x).toBeCloseTo((1354 * 16) / 2048, 10);
    expect(a1!.advance).toBe(762 / 64);
  });

  it('is a pure additive option: omitting it reproduces the flat-fontSizePx result exactly', () => {
    const withCallback = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontSizePxAt: () => 16,
      lineSpacingPx: 3,
    });
    const flat = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(withCallback).toEqual(flat);
  });

  it('skips kerning across a size boundary (a proxy for a shaped-run boundary — no GPOS pair spans two Items)', () => {
    OPEN_SANS_METRICS.kerning.AB = -256;
    try {
      const layout = shapeText('AB', {
        fontSizePx: 16,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        fontSizePxAt: (i) => (i === 0 ? 16 : 18),
        lineSpacingPx: 3,
      });
      const [a] = layout.lines[0]!.glyphs;
      // No -2px kerning fold-in, unlike the same-size case in the kerning
      // plumbing suite above.
      expect(a!.advance).toBeCloseTo((1354 * 16) / 2048, 10);
    } finally {
      delete OPEN_SANS_METRICS.kerning.AB;
    }
  });

  it("line-break width accounting still uses each character's own (possibly smaller or larger) advance", () => {
    // Two 'A's at 40px each (80px total) overflow a 60px box on their own;
    // shrinking the second character to 8px brings the pair under budget.
    const wideLayout = shapeText('A A', {
      fontSizePx: 40,
      boxWidthPx: 60,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      fontSizePxAt: () => 40,
      lineSpacingPx: 3,
    });
    expect(wideLayout.lines.length).toBeGreaterThan(1);

    const mixedLayout = shapeText('A A', {
      fontSizePx: 40,
      boxWidthPx: 60,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      fontSizePxAt: (i) => (i === 0 ? 40 : 8),
      lineSpacingPx: 3,
    });
    expect(mixedLayout.lines.map((l) => l.text)).toEqual(['A A']);
  });
});

// FontVariation embolden widens every advance by `embolden * size / 64` px: `_get_extra_advance`
// (`text_server_adv.cpp:3231-3243`) adds it to `x_advance` at `:7077`, before the whole-pixel round.
// A face carries its embolden, so a character's embolden is that of the face `fontMetricsAt` names.
describe('shapeText — embolden (extra advance per glyph)', () => {
  afterEach(() => {
    delete OPEN_SANS_METRICS.kerning.AB;
  });

  /** Shapes `text` with each character's face emboldened by `emboldenAt`; none is the plain face. */
  function shapeBold(text: string, fontSizePx: number, emboldenAt?: (i: number) => number) {
    return shapeText(text, {
      fontSizePx,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetricsAt:
        emboldenAt && ((i) => withVariation(OPEN_SANS_FONT_METRICS, { embolden: emboldenAt(i) })),
    }).lines[0]!.glyphs;
  }

  it('adds embolden * size / 64 to a subpixel advance: 1.2 at 16 px is 0.3 px', () => {
    // 'A' is 677/64 px at 16 px (see `fontSizePxAt` above), so bold is 677/64 + 0.3.
    const [a0, a1] = shapeBold('AA', 16, () => 1.2);
    expect(a0!.advance).toBeCloseTo(677 / 64 + 0.3, 10);
    expect(a1!.x).toBeCloseTo(677 / 64 + 0.3, 10);
  });

  it('scales with the size: 1.2 at 20 px is 0.375 px, and 2.5 at 16 px is 0.625 px', () => {
    // The difference of two shapes isolates the extra advance from the quantised base.
    const at20 = shapeBold('A', 20, () => 1.2)[0]!.advance;
    const plain20 = shapeBold('A', 20)[0]!.advance;
    expect(at20 - plain20).toBeCloseTo(0.375, 10);
    expect(shapeBold('A', 16, () => 2.5)[0]!.advance - shapeBold('A', 16)[0]!.advance).toBeCloseTo(0.625, 10);
  });

  it('adds nothing for an embolden of 0, or with no fontMetricsAt', () => {
    expect(shapeBold('AB', 16, () => 0)).toEqual(shapeBold('AB', 16));
  });

  it('adds before the whole-pixel round above 20 px, so the remainder carries', () => {
    // 'A' at 40 px is 1693/64 = 26.453125. Bold adds 1.2 * 40 / 64 = 0.75, so the full advances
    // 27.203125, 27.40625, 27.609375 and 26.8125 round to 27, 27, 28 and 27 with a carried remainder.
    const advances = shapeBold('AAAA', 40, () => 1.2).map((g) => g.advance);
    expect(advances).toEqual([27, 27, 28, 27]);
  });

  it('restarts the carried remainder where the face changes (a new shaped run)', () => {
    // The first two glyphs round to 27 and 27 (remainder 0.40625). A new run starts at 0, so the
    // plain 'A' is 26.453125 -> 26 (remainder 0.453125) and the last is 26.90625 -> 27.
    const advances = shapeBold('AAAA', 40, (i) => (i < 2 ? 1.2 : 0)).map((g) => g.advance);
    expect(advances).toEqual([27, 27, 26, 27]);
  });

  it('skips kerning across an embolden boundary, as across a size boundary', () => {
    OPEN_SANS_METRICS.kerning.AB = -256;
    const [a] = shapeBold('AB', 16, (i) => (i === 0 ? 0 : 1.2));
    expect(a!.advance).toBeCloseTo(677 / 64, 10);
  });

  it('skips kerning and restarts the remainder between two faces that differ only in identity', () => {
    OPEN_SANS_METRICS.kerning.AB = -256;
    const other: FontMetrics = { ...OPEN_SANS_FONT_METRICS };
    const [a] = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetricsAt: (i) => (i === 0 ? OPEN_SANS_FONT_METRICS : other),
    }).lines[0]!.glyphs;
    expect(a!.advance).toBeCloseTo(677 / 64, 10);
  });

  it("records each glyph's outline growth for the painter, and leaves a plain glyph without one", () => {
    const [plain, bold] = shapeBold('AB', 16, (i) => (i === 0 ? 0 : 1.2));
    expect(plain!.emboldenGrowthPx).toBeUndefined();
    expect(bold!.emboldenGrowthPx).toBeCloseTo(1.2, 10);
  });

  it("grows each glyph's outline at its own size", () => {
    const glyphs = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontSizePxAt: (i) => (i === 0 ? 16 : 32),
      fontMetricsAt: () => withVariation(OPEN_SANS_FONT_METRICS, { embolden: 1.2 }),
    }).lines[0]!.glyphs;
    expect(glyphs.map((g) => g.emboldenGrowthPx)).toEqual([1.2, 2.4]);
  });

  it("takes a face's own embolden from its FontMetrics when fontMetricsAt names none", () => {
    const boldFace: FontMetrics = {
      hasGlyph: () => true,
      kind: 'canvas',
      unitsPerEm: 1000,
      ascent: 800,
      descent: 200,
      getGlyphAdvanceUnits: () => 500,
      getKerningAdjustmentUnits: () => 0,
      averageAdvanceUnits: 500,
      embolden: 1.2,
    };
    const glyphs = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetrics: boldFace,
    }).lines[0]!.glyphs;
    // 500 units at 1000 per em, 16 px: 8 px, plus 0.3.
    expect(glyphs[0]!.advance).toBeCloseTo(8.3, 10);
    expect(glyphs[0]!.emboldenGrowthPx).toBeCloseTo(1.2, 10);
  });
});

// RichTextLabel shapes each style in its own font (`rich_text_label.cpp:3226-3296`), so one layout
// advances and draws each character by its own face.
describe('shapeText — a face for each character', () => {
  const wideFace: CanvasFontMetrics = {
    hasGlyph: () => true,
    kind: 'canvas',
    unitsPerEm: 1000,
    ascent: 800,
    descent: 200,
    getGlyphAdvanceUnits: () => 1000,
    getKerningAdjustmentUnits: () => 0,
    averageAdvanceUnits: 1000,
    cssFontFamily: 'wide-face',
  };

  function shapeFaces(text: string, faceAt: (i: number) => FontMetrics) {
    return shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetricsAt: faceAt,
    }).lines[0]!.glyphs;
  }

  it("advances each character by its own face's glyph advance", () => {
    const glyphs = shapeFaces('AA', (i) => (i === 0 ? OPEN_SANS_FONT_METRICS : wideFace));
    expect(glyphs[0]!.advance).toBeCloseTo(677 / 64, 10);
    expect(glyphs[1]!.advance).toBe(16);
  });

  it('records the face each glyph was shaped in, and the layout face for a text with one face', () => {
    const glyphs = shapeFaces('AA', (i) => (i === 0 ? OPEN_SANS_FONT_METRICS : wideFace));
    expect([glyphs[0]!.fontMetrics, glyphs[1]!.fontMetrics]).toEqual([OPEN_SANS_FONT_METRICS, wideFace]);
    const plain = shapeText('A', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetrics: wideFace,
    });
    expect(plain.lines[0]!.glyphs[0]!.fontMetrics).toBe(wideFace);
  });
});

describe('shapeText — a character its face draws apart', () => {
  const OBJECT = '\ufffc';
  // Montserrat maps no glyph to U+FFFC, so its run shaping reads glyph 0 there.
  const shaped = sfntFace(fixtureSfnt('montserrat-semibold-subset.ttf'));

  /** `face` that draws `OBJECT` apart from its runs, one em wide. */
  function objectFace(face: FontMetrics): FontMetrics {
    return Object.create(face, {
      hasGlyph: { value: (ch: string) => ch === OBJECT || face.hasGlyph(ch) },
      drawsApart: { value: (ch: string) => ch === OBJECT },
      getGlyphAdvanceUnits: {
        value: (ch: string) => (ch === OBJECT ? face.unitsPerEm : face.getGlyphAdvanceUnits(ch)),
      },
    });
  }

  it('advances by its character advance in a face with run shaping, as in a face with none', () => {
    const [inShapedFace] = glyphsOf(OBJECT, objectFace(shaped), 40);
    const [inUnshapedFace] = glyphsOf(OBJECT, objectFace(unshapedFace(shaped)), 40);
    expect([inShapedFace!.advance, inUnshapedFace!.advance]).toEqual([40, 40]);
  });

  it('takes no glyph of the font', () => {
    const [glyph] = glyphsOf(OBJECT, objectFace(shaped), 40);
    expect(glyph!.glyphIndex).toBeUndefined();
  });

  it('leaves the shaped glyphs on either side of it in the run shaping', () => {
    const glyphs = glyphsOf(`a${OBJECT}b`, objectFace(shaped), 40);
    expect(glyphs.map((glyph) => glyph.glyphIndex !== undefined)).toEqual([true, false, true]);
  });
});

// Ascent and descent are FreeType's pixel-quantised values, each ceiled before summing
// (modules/text_server_adv/text_server_adv.cpp:1515-1516).
describe('shapeText — line pitch', () => {
  it('pins line height at font size 16 to 26px (ceil(ascent)+ceil(descent)+3, not the raw float sum of 24.79)', () => {
    const layout = shapeText('X', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.linePitchPx).toBe(26);
  });

  it('reports total height as lines.length * linePitchPx', () => {
    const layout = shapeText('AAAA\nBBBB\nCCCC', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.lines).toHaveLength(3);
    expect(layout.heightPx).toBe(3 * 26);
  });
});

describe('shapeText — empty text', () => {
  it('shapes to exactly one empty line', () => {
    const layout = shapeText('', {
      fontSizePx: 16,
      boxWidthPx: 100,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      lineSpacingPx: 3,
    });
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0]!.text).toBe('');
    expect(layout.heightPx).toBe(26);
  });
});

describe('shapeText — TextLayoutResult.fontMetrics / baselineOffsetPx (the shaping/painting dispatch seam)', () => {
  it('echoes back the default OPEN_SANS_FONT_METRICS (kind "bundled") and its own ceil(ascent) as baselineOffsetPx when no fontMetrics option is given', () => {
    const layout = shapeText('X', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.fontMetrics?.kind).toBe('bundled');
    // ceil(2189 * 16/2048) = 18, from OPEN_SANS_METRICS.ascent through the arithmetic
    // of `getFontAscentPx` in fontMetrics.ts.
    expect(layout.baselineOffsetPx).toBe(18);
  });

  it('a font of kind "canvas" shapes through the same line-breaking and placement code, at its own advances', () => {
    const canvasMetrics: FontMetrics = {
      hasGlyph: () => true,
      kind: 'canvas',
      unitsPerEm: 1000,
      ascent: 800,
      descent: 200,
      getGlyphAdvanceUnits: () => 500,
      getKerningAdjustmentUnits: () => 0,
      averageAdvanceUnits: 500,
    };
    const layout = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: canvasMetrics,
      lineSpacingPx: 3,
    });
    expect(layout.fontMetrics).toBe(canvasMetrics);
    // 500 design units @ unitsPerEm 1000, size 16 -> 8px.
    expect(layout.lines[0]!.glyphs[0]!.advance).toBeCloseTo(8, 10);
    // ceil(800 * 16/1000) = 13.
    expect(layout.baselineOffsetPx).toBe(13);
  });
});

describe('shapeParagraphs and wrapParagraphs', () => {
  const TEXT = 'some words that wrap\na\tsecond line';
  const SHAPE = { fontSizePx: 16, paragraphSeparator: '\n', tabStopsPx: [40] };

  it.each([0, 1, 60, 90, 400])(
    'give the layout of shapeText from one shaping at a width of %d px',
    (boxWidthPx) => {
      const shaped = shapeParagraphs(TEXT, SHAPE);
      wrapParagraphs(shaped, { boxWidthPx: 33, autowrapMode: 1, lineSpacingPx: 0 });
      const wrap = { boxWidthPx, autowrapMode: 3 as const, lineSpacingPx: 3 };
      expect(wrapParagraphs(shaped, wrap)).toEqual(shapeText(TEXT, { ...SHAPE, ...wrap }));
    }
  );

  it('keep the text that uppercase changes', () => {
    const shaped = shapeParagraphs('straße', { fontSizePx: 16, uppercase: true });
    expect(wrapParagraphs(shaped, { boxWidthPx: 0, autowrapMode: 0, lineSpacingPx: 0 }).shapedText).toBe(
      'STRASSE'
    );
  });

  it('give an empty text one line', () => {
    const shaped = shapeParagraphs('', { fontSizePx: 16 });
    expect(wrapParagraphs(shaped, { boxWidthPx: 10, autowrapMode: 3, lineSpacingPx: 0 }).lines).toHaveLength(
      1
    );
  });
});

describe('soloLineLayout — re-wrapping one line of an already-shaped result', () => {
  const FAKE_SCENE_FONT_METRICS: CanvasFontMetrics = {
    hasGlyph: () => true,
    kind: 'canvas',
    cssFontFamily: 'tscn-scene-font-test',
    unitsPerEm: 1000,
    ascent: 800,
    descent: 200,
    getGlyphAdvanceUnits: () => 500,
    getKerningAdjustmentUnits: () => 0,
    averageAdvanceUnits: 500,
  };

  it("echoes the parent's own fontMetrics — TextRun dispatches paint by layout.fontMetrics.kind, so a scene-font line must not fall back to the bundled face", () => {
    const parent = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: FAKE_SCENE_FONT_METRICS,
      lineSpacingPx: 3,
    });
    const solo = soloLineLayout(parent.lines[0]!, parent);
    expect(solo.fontMetrics).toBe(FAKE_SCENE_FONT_METRICS);
    expect(solo.baselineOffsetPx).toBe(parent.baselineOffsetPx);
    expect(solo.linePitchPx).toBe(parent.linePitchPx);
  });

  it('echoes the bundled face when the parent was shaped against it', () => {
    const parent = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    const solo = soloLineLayout(parent.lines[0]!, parent);
    expect(solo.fontMetrics).toBe(parent.fontMetrics);
    expect(solo.fontMetrics.kind).toBe('bundled');
  });

  it('takes its width from the LINE, not the parent — a multi-line parent reports its widest line', () => {
    const parent = shapeText('WWWW\nI', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    const narrow = soloLineLayout(parent.lines[1]!, parent);
    expect(narrow.widthPx).toBe(parent.lines[1]!.widthPx);
    expect(narrow.widthPx).toBeLessThan(parent.widthPx);
    expect(narrow.heightPx).toBe(parent.linePitchPx);
    expect(narrow.lines).toHaveLength(1);
  });

  it('takes the face a caller names: a RichTextLabel run draws in its own face, not the paragraph one', () => {
    const parent = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
    });
    const bold = withVariation(OPEN_SANS_FONT_METRICS, { embolden: 1.2 });
    const solo = soloLineLayout(parent.lines[0]!, parent, bold);
    expect(solo.fontMetrics).toBe(bold);
  });

  describe('heightPx', () => {
    const shapeAB = () =>
      shapeText('AB', {
        fontSizePx: 16,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        fontMetrics: FAKE_SCENE_FONT_METRICS,
        lineSpacingPx: 0,
      });

    it('is the pitch for a line of the parent face', () => {
      const parent = shapeAB();
      // ceil(800 * 16/1000) + ceil(200 * 16/1000) = 13 + 4.
      expect(soloLineLayout(parent.lines[0]!, parent).heightPx).toBe(17);
    });

    // A glyph of a fallback face with a deeper descent is cut at the bottom of a raster one pitch high.
    it('reaches the deepest descent of a glyph on the line, below the baseline', () => {
      const parent = shapeAB();
      const deep: CanvasFontMetrics = { ...FAKE_SCENE_FONT_METRICS, descent: 600 };
      const line = parent.lines[0]!;
      const withDeepGlyph = { ...line, glyphs: [line.glyphs[0]!, { ...line.glyphs[1]!, fontMetrics: deep }] };
      // The baseline 13 plus ceil(600 * 16/1000) = 10.
      expect(soloLineLayout(withDeepGlyph, parent).heightPx).toBe(23);
    });

    // `_shape_substr` grows the line's descent by a glyph's downward `y_off`, past any face descent.
    it('reaches a glyph offset down past the face descent, below the baseline', () => {
      const parent = shapeAB();
      const line = parent.lines[0]!;
      const withLoweredGlyph = { ...line, glyphs: [line.glyphs[0]!, { ...line.glyphs[1]!, yOffset: 9 }] };
      // The baseline 13 plus the offset 9, over the face descent 4.
      expect(soloLineLayout(withLoweredGlyph, parent).heightPx).toBe(22);
    });

    it('is the pitch for a line with no glyph', () => {
      const parent = shapeAB();
      const empty = { ...parent.lines[0]!, glyphs: [] };
      expect(soloLineLayout(empty, parent).heightPx).toBe(17);
    });
  });
});

/**
 * `shapedTextSizeWidthPx` against Godot 4.6.3 (`modules/text_server_adv/text_server_adv.cpp:7524-7537`).
 * At size 16, `get_string_size` ceils the `get_char_size` sums, even a 0.03 px overhang:
 * "Master volume" 115.875 to 116, "Music bed" 78.453125 to 79, "Threat level" 91.03125 to 92,
 * "Ma" 24.03125 to 25, "M" 14.75 to 15.
 */
describe('shapedTextSizeWidthPx (text_server_adv.cpp:7524-7537)', () => {
  it('ceils a fractional pen advance to the next whole pixel', () => {
    expect(shapedTextSizeWidthPx(115.875)).toBe(116);
    expect(shapedTextSizeWidthPx(91.03125)).toBe(92);
  });

  it('leaves a whole-pixel advance alone — an integral sum is already the shaped size', () => {
    expect(shapedTextSizeWidthPx(70)).toBe(70);
    expect(shapedTextSizeWidthPx(0)).toBe(0);
  });

  it('ceils TOWARD POSITIVE INFINITY, so a negative width rounds up to zero rather than away from it', () => {
    expect(shapedTextSizeWidthPx(-0.5)).toBe(-0);
    expect(shapedTextSizeWidthPx(-2.25)).toBe(-2);
  });

  it('rounds the width to 32-bit float before the ceil, whose steps are 8 px at 1e8', () => {
    expect(shapedTextSizeWidthPx(100000050)).toBe(100000048);
    expect(shapedTextSizeWidthPx(70.0000001)).toBe(70);
  });

  it("is the ceil of shapeText's own raw advance sum, for text of the bundled font", () => {
    const layout = shapeText('Master volume', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.widthPx).toBeCloseTo(115.875, 6);
    expect(shapedTextSizeWidthPx(layout.widthPx)).toBe(116);
  });
});

/**
 * Per-glyph advances read from Godot 4.6.3 (`shaped_text_get_glyphs` on `ThemeDB.fallback_font`),
 * one string per side of the size branch at `text_server_adv.cpp:6936`. At 16 (`subpos` true) each
 * advance is a whole 1/64 px: `l` is 286/64, not 4.4609375. At 28 each is a whole pixel with the
 * remainder carried (`text_server_adv.cpp:7080`), so the two `E`s of "FIELD OPERATIONS" are 16 and 15.
 */
describe('shapeText — glyph advances vs real Godot (text_server_adv.cpp:6936,7077-7084)', () => {
  it('size 16, subpixel positioning ON: each advance is FreeType 26.6-quantized, not a continuous hmtx scale', () => {
    const layout = shapeText('Threat level', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.lines[0]!.glyphs.map((g) => g.advance)).toEqual([
      9.046875, 10.171875, 6.90625, 9.21875, 9.28125, 6.328125, 4.15625, 4.46875, 9.21875, 8.546875, 9.21875,
      4.46875,
    ]);
    expect(layout.widthPx).toBe(91.03125);
    expect(shapedTextSizeWidthPx(layout.widthPx)).toBe(92);
  });

  it('size 28, subpixel positioning OFF: each advance is a whole pixel, with the rounding remainder carried forward', () => {
    const layout = shapeText('FIELD OPERATIONS', {
      fontSizePx: 28,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
    });
    expect(layout.lines[0]!.glyphs.map((g) => g.advance)).toEqual([
      15, 8, 16, 15, 21, 7, 22, 18, 15, 18, 19, 15, 9, 22, 22, 15,
    ]);
    expect(layout.widthPx).toBe(257);
    expect(shapedTextSizeWidthPx(layout.widthPx)).toBe(257);
  });

  it('size 32: the second unit of a surrogate pair rounds nothing, so the remainder carries to the next glyph', () => {
    // 1056 units at 32 px over a 2048-unit em is 16.5 px: 17, then 16 with the carried -0.5.
    const face: FontMetrics = {
      ...OPEN_SANS_FONT_METRICS,
      shaping: undefined,
      hasGlyph: () => true,
      getGlyphAdvanceUnits: () => 1056,
    };
    const layout = shapeText('😀😀', {
      fontSizePx: 32,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      fontMetrics: face,
    });
    expect(layout.lines[0]!.glyphs.map((g) => g.advance)).toEqual([17, 16]);
  });
});

// Godot rounds no glyph of index 0 and leaves the remainder as it was (`text_server_adv.cpp:7060`).
// Each glyph of this face is 16.5 px at 32 px, so the third leaves a remainder of -0.5.
it('keeps a 0 advance for a zero-width space after a remainder of -0.5', () => {
  const face: FontMetrics = {
    ...OPEN_SANS_FONT_METRICS,
    shaping: undefined,
    hasGlyph: (ch) => ch !== '\u0378',
    getGlyphAdvanceUnits: () => 1056,
  };
  const layout = shapeText('AAA\u200BA', {
    fontSizePx: 32,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 3,
    fontMetrics: face,
  });
  expect(layout.lines[0]!.glyphs.map((g) => g.advance)).toEqual([17, 16, 17, 0, 16]);
});

// Godot forces a cluster that starts with U+200C, U+200D, U+2060 or U+FEFF to glyph index 0
// (`text_server_adv.cpp:7052-7055`), so it rounds nothing, though the face shapes it at a 0 advance.
it('keeps a 0 advance for a shaped zero-width joiner after a remainder of -0.5', () => {
  const face: FontMetrics = {
    ...OPEN_SANS_FONT_METRICS,
    shaping: undefined,
    getGlyphAdvanceUnits: (ch) => (ch === '\u200D' ? 0 : 1056),
  };
  const layout = shapeText('AAA\u200DA', {
    fontSizePx: 32,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 3,
    fontMetrics: face,
  });
  expect(layout.lines[0]!.glyphs.map((g) => g.advance)).toEqual([17, 16, 17, 0, 16]);
});

/**
 * Godot shapes each script run apart (`ScriptIterator`, `text_server_adv.cpp:7346-7352`), so the
 * rounding remainder restarts where the script changes. Each glyph of this face is 16.5 px at 32 px:
 * one run rounds 17, 16, 17, 16, and a new run starts again at 17.
 */
describe('shapeText — script runs', () => {
  const face: FontMetrics = {
    ...OPEN_SANS_FONT_METRICS,
    shaping: undefined,
    hasGlyph: (ch) => ch !== '\u0378',
    getGlyphAdvanceUnits: () => 1056,
    getKerningAdjustmentUnits: (_left, right) => (right === 'V' || right === '\u0474' ? -256 : 0),
  };
  const advancesOf = (text: string): number[] =>
    shapeText(text, {
      fontSizePx: 32,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      fontMetrics: face,
    }).lines[0]!.glyphs.map((g) => g.advance);

  it('carries the remainder through one script', () => {
    expect(advancesOf('AAAA')).toEqual([17, 16, 17, 16]);
  });

  // A kern of -256 units is -4 px at 32 px.
  it('kerns a pair inside one script and no pair across a script change', () => {
    expect(advancesOf('AV')[0]).toBe(13);
    expect(advancesOf('A\u0474')[0]).toBe(17);
  });

  it('restarts the remainder at a Cyrillic letter, and again at the Latin letter after it', () => {
    expect(advancesOf('AAA\u0416A')).toEqual([17, 16, 17, 17, 17]);
  });

  it('restarts the remainder after an unassigned code point, whose script is Unknown', () => {
    expect(advancesOf('AAA\u0378A')).toEqual([17, 16, 17, 0, 17]);
  });

  // Godot 4.6.3 at 40 px: `)` is 13 in `Ж(AЖ)`, as alone, and 12 after `Ж`. The run that learns its
  // script gives it to the open brackets, and no later run takes them back (`script_iterator.cpp:158`).
  it('gives a closing bracket the script its opening bracket took', () => {
    expect(advancesOf('\u0416(A\u0416)')).toEqual([17, 16, 17, 17, 17]);
  });

  it('keeps a space and a combining mark in the script run around them', () => {
    expect(advancesOf('A A')).toEqual([17, 17, 16]);
    expect(advancesOf('A\u0301A').at(-1)).toBe(16);
  });

  it('shapes an emoji apart from the letters around it', () => {
    expect(advancesOf('AAA\u{1F600}A')).toEqual([17, 16, 17, 17, 17]);
  });
});

// `Label::_shape` splits on `paragraph_separator` first, keeping empty entries, and ends each
// paragraph with a ZERO WIDTH SPACE (`label.cpp:158-166`). The break loop drops an empty range
// (`text_server.cpp:948`), so the terminator keeps an empty paragraph as a line. Label3D
// (`label_3d.cpp:485,530`) and `TextParagraph` do not split, so their blank lines collapse.
describe('shapeText — paragraphSeparator (Label::_shape)', () => {
  const para = (text: string): ReturnType<typeof shapeText> =>
    shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      paragraphSeparator: '\n',
    });

  it('keeps the empty paragraph between two hard breaks as its own line', () => {
    const layout = para('a\n\nb');
    expect(layout.lines).toHaveLength(3);
    expect(layout.lines[1]!.widthPx).toBe(0);
  });

  it('keeps every empty paragraph in a run of them', () => {
    expect(para('x\n\ny\n\nz').lines).toHaveLength(5);
  });

  it('keeps the trailing empty paragraph a final separator produces', () => {
    // `split` yields ["a", ""], and the second entry is still a paragraph.
    expect(para('a\n').lines).toHaveLength(2);
  });

  // The tail push ends at `range.y`, the shaped text's end with no end trim
  // (`text_server.cpp:1185-1200`), so the last line of each paragraph carries the ZWSP, at no width.
  it('carries the terminator on the line without moving any visible metric', () => {
    const opts = { fontSizePx: 16, boxWidthPx: 0, autowrapMode: AutowrapMode.AUTOWRAP_OFF, lineSpacingPx: 3 };
    const split = shapeText('AAAA BBBB', { ...opts, paragraphSeparator: '\n' });
    const unsplit = shapeText('AAAA BBBB', opts);
    expect(split.lines[0]!.text).toBe(`AAAA BBBB${'\u200b'}`);
    expect(split.widthPx).toBe(unsplit.widthPx);
    expect(split.lines[0]!.glyphs.at(-1)!.advance).toBe(0);
  });

  // RichTextLabel adds its ZWSP for an ITEM_NEWLINE (`rich_text_label.cpp:626-644`), so only a
  // paragraph that a "\n" ends carries one.
  it('leaves the last paragraph unterminated with a terminator that is a span of its own', () => {
    const layout = shapeText('ab\ncd', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      paragraphSeparator: '\n',
      isTerminatorOwnSpan: true,
    });
    expect(layout.lines.map((l) => l.text)).toEqual([`ab${'\u200b'}`, 'cd']);
  });

  it('is off by default — the callers whose engine counterpart never splits', () => {
    expect(
      shapeText('a\n\nb', {
        fontSizePx: 16,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        lineSpacingPx: 3,
      }).lines
    ).toHaveLength(2);
  });
});

describe('shapeText — tab_stops (ShapeTextOptions.tabStopsPx, label.cpp:196-198,228-230)', () => {
  const opts = { fontSizePx: 16, boxWidthPx: 0, autowrapMode: AutowrapMode.AUTOWRAP_OFF, lineSpacingPx: 3 };

  it("a tab's advance lands on the next stop past the pen — 'A' = 10.578125px, stop 15 -> tab advance 4.421875", () => {
    const layout = shapeText('A\tB', { ...opts, tabStopsPx: [15] });
    expect(layout.lines[0]!.glyphs[1]!.char).toBe('\t');
    expect(layout.lines[0]!.glyphs[1]!.advance).toBeCloseTo(4.421875, 10);
    expect(layout.lines[0]!.glyphs[2]!.x).toBeCloseTo(10.578125 + 4.421875, 10);
  });

  it('restarts the tab-stop cycle at each EMITTED line, not the paragraph (second `shaped_text_tab_align` pass, label.cpp:228-230)', () => {
    const layout = shapeText('A\tB\nA\tB', { ...opts, tabStopsPx: [15] });
    expect(layout.lines).toHaveLength(2);
    // Both lines' tabs land on the SAME stop despite line 2 starting at a
    // large cumulative paragraph offset -- proof the second pass measures
    // from line 2's own pen origin, not the paragraph's.
    expect(layout.lines[0]!.glyphs[1]!.advance).toBeCloseTo(4.421875, 10);
    expect(layout.lines[1]!.glyphs[1]!.advance).toBeCloseTo(4.421875, 10);
  });

  it('aligns the tab after an astral character, and leaves every other advance as it was', () => {
    const plain = shapeText('\u{1F600}\tB', opts).lines[0]!.glyphs;
    const aligned = shapeText('\u{1F600}\tB', { ...opts, tabStopsPx: [40] }).lines[0]!.glyphs;
    const tabIndex = aligned.findIndex((glyph) => glyph.char === '\t');
    expect(aligned[tabIndex + 1]!.x).toBeCloseTo(40, 10);
    aligned.forEach((glyph, i) => {
      if (i !== tabIndex) expect(glyph.advance).toBe(plain[i]!.advance);
    });
  });

  it('gives a tab that no stop aligns no advance, so the next glyph sits against the last (measured, Godot 4.6.3)', () => {
    const [a, tab, b] = shapeText('A\tB', opts).lines[0]!.glyphs;
    expect(tab!.advance).toBe(0);
    expect(b!.x).toBe(a!.x + a!.advance);
  });

  it('takes the width of a line past an infinite stop into no widest line', () => {
    const { lines, widthPx } = shapeText('A\tB\nB', { ...opts, tabStopsPx: [Infinity] });
    expect(widthPx).toBe(lines[1]!.widthPx);
  });

  it('no stops is a no-op, matching every caller before this option existed', () => {
    const withoutOption = shapeText('A\tB', opts);
    const withEmptyStops = shapeText('A\tB', { ...opts, tabStopsPx: [] });
    expect(withEmptyStops.lines[0]!.glyphs[1]!.advance).toBe(withoutOption.lines[0]!.glyphs[1]!.advance);
  });
});

describe('hasFiniteWidth (text_server_adv.cpp:5730-5734)', () => {
  const lineOf = (text: string, tabStopsPx: number[]) =>
    shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      tabStopsPx,
    }).lines[0]!;

  it('is true for a line whose tab reaches a stop', () => {
    expect(hasFiniteWidth(lineOf('A\tB', [15]))).toBe(true);
  });

  it('is false for a line whose tab reaches for an infinite stop', () => {
    expect(hasFiniteWidth(lineOf('A\tB', [Infinity]))).toBe(false);
  });

  it('is true for an empty line, which is 0 px wide', () => {
    expect(hasFiniteWidth(lineOf('', [Infinity]))).toBe(true);
  });
});

describe('shapeText — autowrap_trim_flags (ShapeTextOptions.autowrapTrimFlags, label.h:45, text_server.cpp:1076-1093)', () => {
  it('undefined defaults to BOTH edge trims on, exactly like every caller before this option existed', () => {
    const withOption = shapeText('AAAA   BBBB', {
      fontSizePx: 16,
      boxWidthPx: 47,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      lineSpacingPx: 3,
      autowrapTrimFlags: 192,
    });
    const withoutOption = shapeText('AAAA   BBBB', {
      fontSizePx: 16,
      boxWidthPx: 47,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      lineSpacingPx: 3,
    });
    expect(withoutOption.lines.map((l) => l.text)).toEqual(withOption.lines.map((l) => l.text));
  });

  it('BREAK_TRIM_END_EDGE_SPACES off (start-only, 64) keeps the trailing spaces the default would drop', () => {
    // "AAAA   " = 54.78125. The 4th 'B' overflows (96.96875 > 90) with the third space as the safe
    // break, and with no end trim the emitted line keeps all three spaces.
    const layout = shapeText('AAAA   BBBB', {
      fontSizePx: 16,
      boxWidthPx: 90,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      lineSpacingPx: 3,
      autowrapTrimFlags: 64,
    });
    expect(layout.lines[0]!.text).toBe('AAAA   ');
    expect(layout.lines[1]!.text).toBe('BBBB');
  });

  it("BREAK_TRIM_START_EDGE_SPACES off (end-only, 128) keeps a hard-break continuation's leading spaces (text_server.cpp:1097-1103, 1101 finalStart)", () => {
    const layout = shapeText('AAAA\n   BBBB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 3,
      autowrapTrimFlags: 128,
    });
    expect(layout.lines[0]!.text).toBe('AAAA');
    expect(layout.lines[1]!.text).toBe('   BBBB');
  });
});

/**
 * `BREAK_TRIM_INDENT` (`servers/text/text_server.cpp:1048-1062,1090-1102,1169`, `doc/classes/TextServer.xml`):
 * the leading tabs and spaces are measured once, capped at `0.6 * width`, and later rows break at
 * `width - indent`. `indent_end` blocks a soft break inside the indent (`:1169`). Only `TextEdit`
 * sets the flag (`text_edit.cpp:285-287`).
 */
describe('shapeText — BREAK_TRIM_INDENT (text_server.cpp:1048-1062,1090-1102)', () => {
  const INDENT = '        ';
  const INDENTED = `${INDENT}alpha bravo charlie`;

  /** The unconstrained shaped width of `text`, to pick a wrap width from. */
  function widthOf(text: string): number {
    return shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
    }).widthPx;
  }

  function rowsAt(boxWidthPx: number, trimIndent: boolean): string[] {
    return shapeText(INDENTED, {
      fontSizePx: 16,
      boxWidthPx,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      lineSpacingPx: 0,
      trimIndent,
    }).lines.map((l) => l.text);
  }

  const WIDTH = widthOf('bravo charlie');

  it('is the width that makes the flag observable at all', () => {
    // Row 0 holds the indent and one word.
    expect(widthOf(`${INDENT}alpha`)).toBeLessThanOrEqual(WIDTH);
    expect(widthOf(`${INDENT}alpha bravo`)).toBeGreaterThan(WIDTH);
    // The two remaining words fit the full width but not the narrowed one.
    expect(WIDTH).toBeGreaterThan(WIDTH - widthOf(INDENT));
    expect(widthOf('bravo charlie')).toBeGreaterThan(WIDTH - widthOf(INDENT));
  });

  it('leaves the rows alone with the flag off', () => {
    expect(rowsAt(WIDTH, false)).toEqual([`${INDENT}alpha`, 'bravo charlie']);
  });

  it('narrows every row past the indent by the indent width', () => {
    expect(rowsAt(WIDTH, true)).toEqual([`${INDENT}alpha`, 'bravo', 'charlie']);
  });

  it('never breaks inside the indent itself (text_server.cpp:1169)', () => {
    expect(rowsAt(WIDTH, true)[0]).toBe(`${INDENT}alpha`);
  });

  it('caps the subtraction at 0.6 of the width, so a continuation row keeps 0.4 of it (text_server.cpp:1062)', () => {
    // An indent wider than 60% of the box: uncapped, it would leave no width and break every word apart.
    const narrow = Math.ceil(widthOf(INDENT) / 0.8);
    expect(widthOf(INDENT)).toBeGreaterThan(0.6 * narrow);
    const rows = rowsAt(narrow, true);
    expect(rows).toContain('bravo');
    expect(rows).toContain('charlie');
  });
});
