/**
 * Tests the RichTextLabel solve against `scene/gui/rich_text_label.cpp`
 * (`:8036-8047`, `:7491-7522`), with OpenSans_SemiBold (`unitsPerEm=2048`, `ascent=2189`,
 * `descent=600`, bake 42) worked by hand, never from the implementation.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fixtureSfnt, fontFile } from '../../../../r3f/controls/native/text/sfntOutlines.testkit';
import { sfntFace } from '../../../../r3f/controls/native/text/sfntFace.testkit';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import { shapeText } from '../../../../r3f/controls/native/text/textLayout';
import {
  getFontAscentPx,
  withVariation,
  type FontMetrics,
} from '../../../../r3f/controls/native/text/fontMetrics';
import { OPEN_SANS_FONT_METRICS } from '../../../../r3f/controls/native/text/openSansFontMetrics';
import type { FontResource } from '../../../../resources/fonts/font/types';
import type { ThemeResource } from '../../../../resources/styles/theme/types';
import * as logger from '@textscene/utils/logger';
import * as resolveNodeFontMetricsModule from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import type { RichTextLabelProperties } from './types';
import {
  richTextLabelMinimumSize,
  richTextLabelTextTheme,
  styledTextRuns,
  layoutRichTextRuns,
  underlineRectPx,
  richTextLabelTextureSlots,
  shapeRichText,
  richTextContentHeightPx,
  richTextImageLeftPx,
  richTextLabelUnderlineAlpha,
  richTextScrollHeightPx,
  richTextSeparations,
  runsReadBoxWidth,
  type RichTextLayout,
} from './nativeSolver';
import { type ParsedImageAlignment, type ParsedImgTag } from './bbcode';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { flatStyleBox } from '../../../../r3f/controls/native/styleBoxFlat';
import { resolveRichTextFaces, richTextStylesInUse } from './styleFaces';
import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';
import type { RichTextReveal } from './visibleCharacters';
import { AutowrapMode, VisibleCharactersBehavior } from '../../../../godot/text/textServerEnums';
import type { EnumValue } from '../../../../godot/classdb/enumNames.js';
import { controlProps } from '../control/testing/controlProps';
import { visualChars } from '../../../../r3f/controls/native/text/textLayout.testkit';
import { RICH_TEXT_LABEL_OBJECT_CHAR } from '../../../../godot/scene/richTextLabel.js';

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** A box height above every text here, so no line starts below it. */
const TALL_BOX_PX = 1000;

const ALL_STYLES = [
  { bold: false, italic: false },
  { bold: true, italic: false },
  { bold: false, italic: true },
  { bold: true, italic: true },
];

type StyledTextRun = ReturnType<typeof styledTextRuns>[number];

/** A plain, white, left-aligned run of `text` at `fontSizePx`, with the fields a test cares about overridden. */
/** What `parseRichTextLabel` fills for the properties whose defaults are not `undefined`. */
const PARSED_DEFAULTS = {
  justificationFlags: 163,
  clipContents: true,
  scrollActive: true,
  scrollFollowing: false,
  scrollFollowingVisibleCharacters: false,
  textDirection: 0,
  language: '',
  structuredTextBidiOverride: 0,
  structuredTextBidiOverrideOptions: [],
};

/** What a node with no direction properties resolves to under the test node's empty locale. */
const NO_BIDI = { language: '' };

/** The properties of a parsed node that `styledTextRuns` reads, from the few a test sets. */
function parsedProps(fields: Partial<RichTextLabelProperties>): RichTextLabelProperties {
  return { justificationFlags: PARSED_DEFAULTS.justificationFlags, ...fields } as RichTextLabelProperties;
}

function textRun(fields: Pick<StyledTextRun, 'text' | 'fontSizePx'> & Partial<StyledTextRun>): StyledTextRun {
  return {
    bold: false,
    italic: false,
    underline: false,
    color: WHITE,
    outline: { sizePx: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
    alignment: 0,
    bidi: NO_BIDI,
    justificationFlags: PARSED_DEFAULTS.justificationFlags,
    tabStopsPx: [],
    ...fields,
  };
}

function node(props: Partial<RichTextLabelProperties>, overrides: Partial<SolveNode> = {}): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: 'RTL',
    node: controlNode('RTL', 'RichTextLabel', { name: 'RTL', ...props }),
    ...overrides,
  });
}

function ctx(withMeasurer = true): SolveContext {
  return {
    theme: nativeTheme(1),
    measureText: withMeasurer ? measureText : null,
    combinedMinimumSize: () => ({ x: 0, y: 0 }),
  };
}

// hmtx advance widths from openSansMetrics.ts:
// 'A' is 1354 design units and 'B' 1350.
const AB_WIDTH = (1354 + 1350) * (16 / 2048); // 21.125
// The shaped size of 'AB': `TS->shaped_text_get_size(...).x` ceils the pen
// advance (`text_server_adv.cpp:7524-7537`), and every minimum size uses it.
const AB_SHAPED_WIDTH = Math.ceil(AB_WIDTH); // 22
// getFontLinePitchPx(OPEN_SANS_METRICS, 16, 0): ceil(2189*16/2048) + ceil(600*16/2048) + 0, not Label's 26:
// `default_theme.cpp:1217` sets `line_separation` 0, not Label's 3 (`:392`).
const OWN_LINE_PITCH = 23;

describe('richTextLabelMinimumSize (rich_text_label.cpp:8036-8047)', () => {
  it('is (1, 0) without fit_content, default autowrap (WORD_SMART, non-OFF floors width to 1, height never counts text at all)', () => {
    expect(richTextLabelMinimumSize(node({ text: 'a very long line indeed' }), ctx())).toEqual({
      x: 1,
      y: 0,
    });
  });

  it('is (0, 0) without fit_content when autowrap is explicitly OFF', () => {
    expect(
      richTextLabelMinimumSize(node({ text: 'a very long line indeed', autowrapMode: 0 }), ctx())
    ).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('is (1, 0) for empty text even WITH fit_content: its one line has no height, unlike the line of an empty Label', () => {
    expect(richTextLabelMinimumSize(node({ fitContent: true }), ctx())).toEqual({ x: 1, y: 0 });
    expect(richTextLabelMinimumSize(node({ fitContent: true, text: '' }), ctx())).toEqual({ x: 1, y: 0 });
  });

  it('empty text + fit_content + autowrap OFF is (0, 0)', () => {
    expect(richTextLabelMinimumSize(node({ fitContent: true, text: '', autowrapMode: 0 }), ctx())).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('fit_content takes the width of the lines with no infinite tab stop, whose width is a NaN in Godot', () => {
    const lines = (text: string) =>
      richTextLabelMinimumSize(
        node({ fitContent: true, text, autowrapMode: 0, tabStopsPx: [Infinity] }),
        ctx()
      );
    expect(lines('A\tBcd').x).toBe(0);
    expect(lines('A\tBcd\nAB').x).toBe(lines('AB').x);
  });

  it('fit_content + autowrap OFF: width is the natural line width, height is ONE line at 23px (not 26 — no line_separation)', () => {
    const result = richTextLabelMinimumSize(node({ fitContent: true, text: 'AB', autowrapMode: 0 }), ctx());
    expect(result.x).toBeCloseTo(AB_SHAPED_WIDTH, 6);
    expect(result.y).toBe(OWN_LINE_PITCH);
  });

  it("fit_content + autowrap OFF + explicit hard break: height is N*23 with NO trailing subtraction (2*23=46, not Label's 2*26-3=49)", () => {
    const result = richTextLabelMinimumSize(
      node({ fitContent: true, text: 'A\nAB', autowrapMode: 0 }),
      ctx()
    );
    expect(result.y).toBe(2 * OWN_LINE_PITCH);
    expect(result.x).toBeCloseTo(AB_SHAPED_WIDTH, 6);
  });

  it('fit_content + default autowrap (WORD_SMART): width still floors to 1 (Size2(1, height) substitution), height still the natural single-line 23px', () => {
    const result = richTextLabelMinimumSize(node({ fitContent: true, text: 'AB' }), ctx());
    expect(result.x).toBe(1);
    expect(result.y).toBe(OWN_LINE_PITCH);
  });

  it('fit_content + default autowrap + explicit hard break: height still counts both natural lines (2*23=46)', () => {
    const result = richTextLabelMinimumSize(node({ fitContent: true, text: 'A\nAB' }), ctx());
    expect(result.x).toBe(1);
    expect(result.y).toBe(2 * OWN_LINE_PITCH);
  });

  it('fit_content + autowrap ON: the height is the text WRAPPED at the width a completed pass resolved', () => {
    // `_validate_line_caches` resizes lines at `text_rect.get_size().width - scroll_w`,
    // then calls `update_minimum_size()` under `fit_content` (`rich_text_label.cpp:3873,3880`),
    // so the height is the wrapped one. 'AB AB' at 22px per 'AB' wraps to two
    // lines in a 30px box.
    const wrapped = richTextLabelMinimumSize(node({ fitContent: true, text: 'AB AB' }), {
      ...ctx(),
      tentativeRect: () => ({ x: 0, y: 0, w: 30, h: 400 }),
    });
    expect(wrapped.y).toBe(2 * OWN_LINE_PITCH);
    expect(wrapped.x).toBe(1);
  });

  // rich_text_label.cpp:8037-8046
  describe('with a normal box that has margins', () => {
    const normal = flatStyleBox(WHITE, { contentMargin: { left: 10, top: 12, right: 14, bottom: 5 } });
    const padded = (props: Partial<RichTextLabelProperties>) => node(props, { styleBoxes: { normal } });

    it('adds the margins without fit_content', () => {
      expect(richTextLabelMinimumSize(padded({ text: 'AB' }), ctx())).toEqual({ x: 24 + 1, y: 17 });
      expect(richTextLabelMinimumSize(padded({ text: 'AB', autowrapMode: 0 }), ctx())).toEqual({
        x: 24,
        y: 17,
      });
    });

    it('adds the margins to the text under fit_content, and to no text', () => {
      const fitted = padded({ text: 'AB', autowrapMode: 0, fitContent: true });
      expect(richTextLabelMinimumSize(fitted, ctx())).toEqual({
        x: 24 + AB_SHAPED_WIDTH,
        y: 17 + OWN_LINE_PITCH,
      });
      expect(richTextLabelMinimumSize(padded({ fitContent: true }), ctx())).toEqual({ x: 25, y: 17 });
    });

    it('wraps the text in the text rect of the resolved width (rich_text_label.cpp:3844,3873)', () => {
      const heightAt = (w: number) =>
        richTextLabelMinimumSize(padded({ fitContent: true, text: 'AB AB' }), {
          ...ctx(),
          tentativeRect: () => ({ x: 0, y: 0, w, h: 400 }),
        }).y;
      expect(heightAt(24 + 50)).toBe(17 + OWN_LINE_PITCH);
      expect(heightAt(24 + 30)).toBe(17 + 2 * OWN_LINE_PITCH);
    });
  });

  it('fit_content + autowrap ON: the FIRST pass, with no resolved width yet, reports the unwrapped height', () => {
    // No `tentativeRect` answer means no completed pass: Godot's pre-resize
    // state, which keeps the exchange non-circular.
    const first = richTextLabelMinimumSize(node({ fitContent: true, text: 'AB AB' }), ctx());
    expect(first.y).toBe(OWN_LINE_PITCH);
  });

  it('treats an absent measurer as no contribution once past the always-known fit_content/empty-text branches', () => {
    expect(
      richTextLabelMinimumSize(node({ fitContent: true, text: 'AB', autowrapMode: 0 }), ctx(false))
    ).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('measures the TAG-STRIPPED plain text when bbcode_enabled, not the raw markup (brackets never contribute to width)', () => {
    const tagged = richTextLabelMinimumSize(
      node({ fitContent: true, autowrapMode: 0, bbcodeEnabled: true, text: '[b]AB[/b]' }),
      ctx()
    );
    const plain = richTextLabelMinimumSize(node({ fitContent: true, autowrapMode: 0, text: 'AB' }), ctx());
    expect(tagged).toEqual(plain);
  });

  it('reads theme_override_font_sizes/normal_font_size, not the theme default, when present', () => {
    const result = richTextLabelMinimumSize(
      node({
        fitContent: true,
        autowrapMode: 0,
        text: 'A',
        themeOverrideFontSizes: { normal_font_size: 32 },
      }),
      ctx()
    );
    // At size 32: ascentPx=ceil(2189*32/2048)=35, descentPx=ceil(600*32/2048)=10 -> ownLinePitch=45.
    expect(result.y).toBe(45);
  });

  it('a [b] span with no bold_font_size override measures at the FALLBACK size (16), not normal_font_size — the same font-size resolution styledTextRuns pins', () => {
    const result = richTextLabelMinimumSize(
      node({
        fitContent: true,
        autowrapMode: 0,
        bbcodeEnabled: true,
        text: 'A[b]A[/b]',
        themeOverrideFontSizes: { normal_font_size: 32 },
      }),
      ctx()
    );
    // 'A' hmtx advance width 1354 design units, unitsPerEm 2048. Plain 'A' at 32px is 21.15625, which
    // rounds to 21. Bold 'A' at the 16px fallback is 10.578125 plus the embolden advance
    // 1.2 * 16 / 64 = 0.3 (below the rounding threshold, so unrounded): 21 + 10.878125 = 31.878125,
    // reported as the ceiled shaped size 32 (`text_server_adv.cpp:7524-7537`).
    expect(result.x).toBe(32);
  });

  it('a [b] span whose bold_font_size matches normal_font_size shapes at that size, with the bold advance on top', () => {
    const result = richTextLabelMinimumSize(
      node({
        fitContent: true,
        autowrapMode: 0,
        bbcodeEnabled: true,
        text: 'A[b]A[/b]',
        themeOverrideFontSizes: { normal_font_size: 32, bold_font_size: 32 },
      }),
      ctx()
    );
    // Both 'A's shape at 32px, above SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE, so each advance rounds to
    // a whole pixel (text_server_adv.cpp:7079-7084). The plain one is 21.15625 -> 21. The bold one adds
    // 1.2 * 32 / 64 = 0.6 (text_server_adv.cpp:3238-3239) and starts its own run, so its remainder
    // restarts: 21.75625 -> 22. Unbold, this is 42 (`fallback_font.get_string_size("AA", ..., 32).x`).
    expect(result.x).toBe(43);
  });

  it("an [img]-only paragraph floors get_minimum_size to the image's OWN box — width the (ceiled) advance, height its own centred ascent+descent", () => {
    const result = richTextLabelMinimumSize(
      node({ fitContent: true, autowrapMode: 0, bbcodeEnabled: true, text: '[img=10x40]a.png[/img]' }),
      ctx()
    );
    // A solo image's decorated advance is exact (10), and centre/centre on an
    // image-only line (textAscent=textDescent=0) splits the 40px height evenly.
    expect(result).toEqual({ x: 10, y: 40 });
  });

  it('the SAME box, for an UNAUTHORED [img] whose 10x40 comes from SolveNode.textureSlots instead of the value form', () => {
    const result = richTextLabelMinimumSize(
      node(
        { fitContent: true, autowrapMode: 0, bbcodeEnabled: true, text: '[img]a.png[/img]' },
        { textureSlots: { 'a.png': { x: 10, y: 40 } } }
      ),
      ctx()
    );
    expect(result).toEqual({ x: 10, y: 40 });
  });

  it('floors to (0, 0) for an unauthored [img] whose textureSlots has not resolved yet', () => {
    const result = richTextLabelMinimumSize(
      node({ fitContent: true, autowrapMode: 0, bbcodeEnabled: true, text: '[img]a.png[/img]' }),
      ctx()
    );
    expect(result).toEqual({ x: 0, y: 0 });
  });
});

describe(`richTextLabelMinimumSize — resolves this RichTextLabel's own PARAGRAPH theme font key ("normal_font", default_theme.cpp:1194)`, () => {
  // An unresolvable font's warn is the observable proof here, as
  // `resolveNodeFontMetrics.test.ts` explains.
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('a theme_override_fonts/normal_font local override is fed to the text engine (fit_content required for the shape branch to run at all)', () => {
    const unresolvableFont = fontFile(undefined);
    const n: SolveNode = {
      ...node({ fitContent: true, text: 'A' }),
      fontOverrides: { normal_font: unresolvableFont },
    };
    richTextLabelMinimumSize(n, ctx());
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('a local override under a different key ("font", Label/Button/etc\'s own key) is not consulted', () => {
    const unresolvableFont = fontFile(undefined);
    const n: SolveNode = {
      ...node({ fitContent: true, text: 'A' }),
      fontOverrides: { font: unresolvableFont },
    };
    richTextLabelMinimumSize(n, ctx());
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('richTextLabelMinimumSize — the faces of [b] and [i] spans', () => {
  const text = '[b]ABABABAB[/b]';
  const bareVariation: FontResource = { kind: 'variation', baseFont: null, fallbacks: [], properties: {} };

  function widthOf(overrides: Partial<SolveNode> = {}) {
    const n = {
      ...node({ fitContent: true, text, bbcodeEnabled: true, autowrapMode: AutowrapMode.AUTOWRAP_OFF }),
      ...overrides,
    };
    return richTextLabelMinimumSize(n, ctx()).x;
  }

  it("measures a [b] span in the default theme's bold, which adds embolden * size / 64 to each advance (text_server_adv.cpp:3238-3239)", () => {
    // Eight 'A'/'B' advances of 1354 and 1350 units at 16px: 84.5px plain, and 8 * 0.3 more emboldened.
    expect(widthOf({ fontOverrides: { bold_font: bareVariation } })).toBe(85);
    expect(widthOf()).toBe(87);
  });

  it("measures a [b] span in the node's bold_font, not the default bold, when it sets one", () => {
    const emboldened: FontResource = {
      kind: 'variation',
      baseFont: null,
      fallbacks: [],
      properties: { variation_embolden: '3' },
    };
    // 3 * 16 / 64 = 0.75px more per advance: 84.5 + 6 = 90.5.
    expect(widthOf({ fontOverrides: { bold_font: emboldened } })).toBe(91);
  });
});

describe('richTextLabelTextTheme', () => {
  it('reads the normal_font_size and default_color overrides', () => {
    const red = { r: 1, g: 0, b: 0, a: 1 };
    const props = controlProps({
      name: 'RTL',
      ...PARSED_DEFAULTS,
      themeOverrideFontSizes: { normal_font_size: 20 },
    });
    const n = node({}, { colors: { default_color: red } });
    expect(richTextLabelTextTheme(n, props)).toEqual({
      fontSizePx: 20,
      color: red,
    });
  });

  it("ignores Label's font_size and font_color keys", () => {
    const props = controlProps({
      name: 'RTL',
      ...PARSED_DEFAULTS,
      themeOverrideFontSizes: { font_size: 20 },
    });
    const n = node({}, { colors: { font_color: { r: 1, g: 0, b: 0, a: 1 } } });
    expect(richTextLabelTextTheme(n, props)).toEqual({
      fontSizePx: 16,
      color: { r: 1, g: 1, b: 1, a: 1 },
    });
  });

  it("resolves the theme's own default font size and RichTextLabel's opaque white absent an override", () => {
    // default_theme.cpp:1205 sets RichTextLabel's default_color to Color(1, 1, 1).
    const resolved = richTextLabelTextTheme(node({}), { name: 'RTL' } as RichTextLabelProperties);
    expect(resolved).toEqual({ fontSizePx: 16, color: { r: 1, g: 1, b: 1, a: 1 } });
  });

  it("(edge) walks the ancestor Theme chain for normal_font_size, same as every other widget's resolveTextTheme (Control::get_theme_font_size, control.cpp:3107-3129)", () => {
    const theme: ThemeResource = {
      defaultFont: null,
      defaultFontSize: 30,
      fonts: {},
      fontSizes: {},
      typeVariations: {},
      properties: {},
    };
    const resolved = richTextLabelTextTheme(node({}, { themeChain: [theme] }), {
      name: 'RTL',
    } as RichTextLabelProperties);
    expect(resolved.fontSizePx).toBe(30);
  });
});

describe('styledTextRuns', () => {
  // Distinct from the fallback (16), so a failure to isolate them shows as a
  // wrong number.
  const NORMAL = 18;
  const FALLBACK = 16;

  it('bbcode disabled: one literal run, no styling, at normalFontSizePx, even if it contains bracket characters', () => {
    expect(
      styledTextRuns(node({}), parsedProps({ text: '[b]x[/b]', bbcodeEnabled: false }), WHITE, NORMAL)
    ).toEqual([textRun({ text: '[b]x[/b]', fontSizePx: NORMAL })]);
  });

  // `add_text` folds each CR LF into an LF (rich_text_label.cpp:4017).
  it('bbcode disabled: reads a CR LF as one LF', () => {
    const [run] = styledTextRuns(
      node({}),
      parsedProps({ text: 'a\r\nb', bbcodeEnabled: false }),
      WHITE,
      NORMAL
    );
    expect(run!.text).toBe('a\nb');
  });

  it('bbcode disabled + empty text: no runs', () => {
    expect(styledTextRuns(node({}), parsedProps({ text: '', bbcodeEnabled: false }), WHITE, NORMAL)).toEqual(
      []
    );
    expect(styledTextRuns(node({}), parsedProps({ bbcodeEnabled: false }), WHITE, NORMAL)).toEqual([]);
  });

  it('bbcode enabled: [b] and [i] set independent flags, plain runs default to the passed color and normalFontSizePx', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: 'plain [b]bold[/b] [i]italic[/i]', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs).toEqual([
      textRun({ text: 'plain ', fontSizePx: NORMAL }),
      textRun({ text: 'bold', bold: true, fontSizePx: FALLBACK }),
      textRun({ text: ' ', fontSizePx: NORMAL }),
      textRun({ text: 'italic', italic: true, fontSizePx: FALLBACK }),
    ]);
  });

  it('bbcode enabled: nested [b][i] combines both flags on one run (RTL_BOLD_ITALICS_FONT, rich_text_label.cpp:5452-5471)', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: '[b][i]x[/i][/b]', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs).toEqual([textRun({ text: 'x', bold: true, italic: true, fontSizePx: FALLBACK })]);
  });

  it('bbcode enabled: [u] sets the underline flag, independent of bold/italic/color, and does NOT change font size (rich_text_label.cpp:4677 push_underline)', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: 'plain [u]underlined[/u] [b][u]bold and underlined[/u][/b]', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs).toEqual([
      textRun({ text: 'plain ', fontSizePx: NORMAL }),
      textRun({ text: 'underlined', underline: true, fontSizePx: NORMAL }),
      textRun({ text: ' ', fontSizePx: NORMAL }),
      textRun({ text: 'bold and underlined', bold: true, underline: true, fontSizePx: FALLBACK }),
    ]);
  });

  it('bbcode enabled: [color=#e0a030] resolves to that RGBA, overriding the passed default; colour alone does not change font size', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: '[color=#e0a030]x[/color]', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs).toEqual([
      textRun({
        text: 'x',
        color: { r: 0xe0 / 255, g: 0xa0 / 255, b: 0x30 / 255, a: 1 },
        fontSizePx: NORMAL,
      }),
    ]);
  });

  it('bbcode enabled: an unrecognised [color] value falls back to the passed default, not white', () => {
    const fallback = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: '[color=not-a-color]x[/color]', bbcodeEnabled: true }),
      fallback,
      NORMAL
    );
    expect(runs[0]!.color).toEqual(fallback);
  });

  it('bbcode enabled: drops zero-length runs (adjacent tags with nothing between)', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: '[b][/b][i]x[/i]', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs).toEqual([textRun({ text: 'x', italic: true, fontSizePx: FALLBACK })]);
  });

  describe('per-run font size (scene/theme/default_theme.cpp:1199-1202, rich_text_label.cpp:3244-3290)', () => {
    it('a [b] run with no bold_font_size override renders at the FALLBACK size (16), never at normalFontSizePx (18) — Theme::get_font_size falls to ThemeDB::get_fallback_font_size, not to a sibling key', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[b]x[/b]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(FALLBACK);
      expect(runs[0]!.fontSizePx).not.toBe(NORMAL);
    });

    it('an [i] run with no italics_font_size override ALSO renders at the fallback size', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[i]x[/i]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(FALLBACK);
    });

    it('an explicit bold_font_size override wins over the fallback', () => {
      const runs = styledTextRuns(
        node({}),
        controlProps({
          name: 'RTL',
          ...PARSED_DEFAULTS,
          text: '[b]x[/b]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: { bold_font_size: 24 },
        }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(24);
    });

    it('a scene that ALSO overrides bold_font_size to match normal_font_size closes the gap (the fixture used to prove this against real Godot)', () => {
      const runs = styledTextRuns(
        node({}),
        controlProps({
          name: 'RTL',
          ...PARSED_DEFAULTS,
          text: '[b]x[/b]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: { bold_font_size: NORMAL },
        }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(NORMAL);
    });

    it('an italics_font_size override applies only to italic-only runs, not to bold-only ones', () => {
      const runs = styledTextRuns(
        node({}),
        controlProps({
          name: 'RTL',
          ...PARSED_DEFAULTS,
          text: '[b]x[/b][i]y[/i]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: { italics_font_size: 20 },
        }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(FALLBACK); // [b], no bold_font_size override.
      expect(runs[1]!.fontSizePx).toBe(20); // [i], honours italics_font_size.
    });

    it('[b][i] combined reads bold_italics_font_size, NOT bold_font_size or italics_font_size', () => {
      const runs = styledTextRuns(
        node({}),
        controlProps({
          name: 'RTL',
          ...PARSED_DEFAULTS,
          text: '[b][i]x[/i][/b]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: { bold_font_size: 20, italics_font_size: 22, bold_italics_font_size: 30 },
        }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(30);
    });

    it("(edge) a [b] run's fallback ALSO walks the ancestor Theme chain — the SAME ancestor default_font_size a themed normal run resolves to, not just this previewer's flat built-in default. Otherwise a themed RichTextLabel's [b] text would diverge from its own normal text in a way real Godot never does (Theme::get_font_size, theme.cpp:658-666)", () => {
      const theme: ThemeResource = {
        defaultFont: null,
        defaultFontSize: 30,
        fonts: {},
        fontSizes: {},
        typeVariations: {},
        properties: {},
      };
      const runs = styledTextRuns(
        node({}, { themeChain: [theme] }),
        parsedProps({ text: '[b]x[/b]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(30);
    });

    it("(edge) an ancestor theme's OWN <RichTextLabel>/font_sizes/bold_font_size entry wins over its default_font_size — the SAME specific-before-default order every other ancestor walk in this codebase follows", () => {
      const theme: ThemeResource = {
        defaultFont: null,
        defaultFontSize: 30,
        fonts: {},
        fontSizes: { RichTextLabel: { bold_font_size: 40 } },
        typeVariations: {},
        properties: {},
      };
      const runs = styledTextRuns(
        node({}, { themeChain: [theme] }),
        parsedProps({ text: '[b]x[/b]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(40);
    });

    it('(edge) a node-local bold_font_size override still wins over the ancestor theme entirely, unchanged from the non-ancestor case above', () => {
      const theme: ThemeResource = {
        defaultFont: null,
        defaultFontSize: 30,
        fonts: {},
        fontSizes: {},
        typeVariations: {},
        properties: {},
      };
      const runs = styledTextRuns(
        node({}, { themeChain: [theme] }),
        controlProps({
          name: 'RTL',
          ...PARSED_DEFAULTS,
          text: '[b]x[/b]',
          bbcodeEnabled: true,
          themeOverrideFontSizes: { bold_font_size: 24 },
        }),
        WHITE,
        NORMAL
      );
      expect(runs[0]!.fontSizePx).toBe(24);
    });
  });

  describe('memoises the per-key ancestor-Theme walk within one call — only 3 distinct style keys exist (bold_font_size/italics_font_size/bold_italics_font_size), so a label with many styled spans must not re-walk once per span', () => {
    let sizeSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      sizeSpy = vi.spyOn(resolveNodeFontMetricsModule, 'resolveNodeFontSizePx');
    });
    afterEach(() => {
      sizeSpy.mockRestore();
    });

    it('five [b] spans walk bold_font_size ONCE, not five times', () => {
      const text = '[b]a[/b][b]b[/b][b]c[/b][b]d[/b][b]e[/b]';
      styledTextRuns(
        node({}),
        {
          text,
          bbcodeEnabled: true,
          justificationFlags: PARSED_DEFAULTS.justificationFlags,
        } as RichTextLabelProperties,
        WHITE,
        NORMAL
      );
      expect(sizeSpy).toHaveBeenCalledTimes(1);
      expect(sizeSpy).toHaveBeenCalledWith(expect.anything(), 'bold_font_size', undefined);
    });

    it('bold/italic/bold+italic spans, each repeated, walk their own key ONCE each — 3 calls total, not 6', () => {
      const text = '[b]a[/b][i]b[/i][b][i]c[/i][/b][b]d[/b][i]e[/i][b][i]f[/i][/b]';
      const runs = styledTextRuns(
        node({}),
        {
          text,
          bbcodeEnabled: true,
          justificationFlags: PARSED_DEFAULTS.justificationFlags,
        } as RichTextLabelProperties,
        WHITE,
        NORMAL
      );
      // The memo changes nothing: still 6 runs, each resolved.
      expect(runs).toHaveLength(6);
      expect(sizeSpy).toHaveBeenCalledTimes(3);
      const keys = sizeSpy.mock.calls.map((call: unknown[]) => call[1]).sort();
      expect(keys).toEqual(['bold_font_size', 'bold_italics_font_size', 'italics_font_size']);
    });
  });

  describe('[img]', () => {
    it('drops the run when imageSizePx cannot resolve it — no width/height/region authored, textureSlots not (yet) resolved, same outcome a failed ResourceLoader::load gives real Godot', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[img]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs).toEqual([]);
    });

    it("resolves to the texture's own natural size once buildSolveTree.ts's walk carries it on SolveNode.textureSlots", () => {
      const n = node({}, { textureSlots: { 'a.png': { x: 64, y: 32 } } });
      const runs = styledTextRuns(
        n,
        parsedProps({ text: '[img]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs).toHaveLength(1);
      expect(runs[0]!.image).toEqual({
        spec: expect.objectContaining({ path: 'a.png', width: 0, height: 0 }),
        sizePx: { x: 64, y: 32 },
      });
    });

    it('resolves width×height authored on the value form, carrying it as the run — width repurposes fontSizePx (imageObjectFontMetrics doc)', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[img=40x20]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs).toHaveLength(1);
      expect(runs[0]!.text).toBe(RICH_TEXT_LABEL_OBJECT_CHAR);
      expect(runs[0]!.fontSizePx).toBe(40);
      expect(runs[0]!.image).toEqual({
        spec: expect.objectContaining({ path: 'a.png', width: 40, height: 20 }),
        sizePx: { x: 40, y: 20 },
      });
    });

    it("resolves a %-form width/height against boxWidthPx — RichTextLabel's own p_width, never a height", () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[img=50%x25%]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL,
        200
      );
      expect(runs[0]!.image!.sizePx).toEqual({ x: 100, y: 50 });
    });

    it('truncates a %-form size to whole pixels, as `_get_image_size` takes `int` (`rich_text_label.h:741`)', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[img=33%x7%]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL,
        260
      );
      expect(runs[0]!.image!.sizePx).toEqual({ x: 85, y: 18 });
    });

    it("a %-form dimension resolves to 0 (unresolvable) when boxWidthPx is not yet known (a solve tree's first pass)", () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: '[img=50%]a.png[/img]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs).toEqual([]); // width resolves to 0, with no height and no region: unsizable.
    });

    it('takes no bold and no italic, and keeps its own color= apart from the colour of the text around it', () => {
      const [run] = styledTextRuns(
        node({}),
        parsedProps({ text: '[b][i][img=10x10 color=#ff0000]a.png[/img][/i][/b]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(run).toMatchObject({ bold: false, italic: false, underline: false, color: WHITE });
      expect(run!.image!.spec.color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    });

    // rich_text_label.cpp:1218,1233-1237
    it('takes the underline and the colour of the tags around it', () => {
      const [run] = styledTextRuns(
        node({}),
        parsedProps({ text: '[u][color=#ff0000][img=10x10]a.png[/img][/color][/u]', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(run).toMatchObject({ underline: true, color: { r: 1, g: 0, b: 0, a: 1 } });
    });

    it('an image run alongside plain text keeps both, in source order', () => {
      const runs = styledTextRuns(
        node({}),
        parsedProps({ text: 'hi[img=10x10]a.png[/img]bye', bbcodeEnabled: true }),
        WHITE,
        NORMAL
      );
      expect(runs.map((r) => r.text)).toEqual(['hi', RICH_TEXT_LABEL_OBJECT_CHAR, 'bye']);
      expect(runs[1]!.image).toBeDefined();
      expect(runs[0]!.image).toBeUndefined();
      expect(runs[2]!.image).toBeUndefined();
    });
  });
});

describe('styledTextRuns [img] size (rich_text_label.cpp:4120-4155 _get_image_size, all six branches)', () => {
  /** The size `styledTextRuns` resolves for one `[img<options>]a.png` run, or null where it drops the run. */
  function imageRunSize(options: string, naturalSize?: Vector2): Vector2 | null {
    const n = node({}, naturalSize ? { textureSlots: { 'a.png': naturalSize } } : {});
    const props = { text: `[img${options}]a.png[/img]`, bbcodeEnabled: true } as RichTextLabelProperties;
    return styledTextRuns(n, props, WHITE, 16)[0]?.image?.sizePx ?? null;
  }

  it('both dimensions given: returned verbatim', () => {
    expect(imageRunSize('=40x20')).toEqual({ x: 40, y: 20 });
  });

  it("width + a region: height keeps the REGION's own aspect (:4130-4134, float arithmetic)", () => {
    expect(imageRunSize('=40 region=0,0,80,40')).toEqual({ x: 40, y: 20 });
  });

  it("height + a region: width keeps the region's own aspect (:4137-4141)", () => {
    expect(imageRunSize(' height=20 region=0,0,80,40')).toEqual({ x: 40, y: 20 });
  });

  it("region only, no dimension: the region's own size verbatim (:4147-4149)", () => {
    expect(imageRunSize(' region=1,2,80,40')).toEqual({ x: 80, y: 40 });
  });

  it('a region with zero area (Rect2::has_area() false) is treated as no region at all', () => {
    expect(imageRunSize(' region=0,0,0,40')).toBeNull();
    expect(imageRunSize('=40 region=0,0,0,40')).toBeNull();
  });

  it("null when the size depends on the texture's own natural pixel size and naturalSize is not (yet) known — neither dimension nor a usable region (:4150-4154)", () => {
    expect(imageRunSize('')).toBeNull();
  });

  it("null for a lone width with no region and no naturalSize — the OTHER dimension needs the texture's natural size (:4126-4128)", () => {
    expect(imageRunSize('=40')).toBeNull();
  });

  it('null for a lone height with no region and no naturalSize (:4133-4135)', () => {
    expect(imageRunSize(' height=40')).toBeNull();
  });

  it("width + naturalSize, no region: height keeps the TEXTURE's own aspect (:4126-4128)", () => {
    expect(imageRunSize('=40', { x: 80, y: 40 })).toEqual({ x: 40, y: 20 });
  });

  it("height + naturalSize, no region: width keeps the texture's own aspect (:4133-4135)", () => {
    expect(imageRunSize(' height=20', { x: 80, y: 40 })).toEqual({ x: 40, y: 20 });
  });

  it("truncates a side that keeps the texture's own aspect (:4133,4144, `int` arithmetic)", () => {
    expect(imageRunSize('=50', { x: 48, y: 32 })).toEqual({ x: 50, y: 33 });
    expect(imageRunSize(' height=50', { x: 32, y: 48 })).toEqual({ x: 33, y: 50 });
  });

  it('keeps the signs of a negative natural size in the aspect', () => {
    expect(imageRunSize('=50', { x: -48, y: -32 })).toEqual({ x: 50, y: 33 });
    expect(imageRunSize('=50', { x: 48, y: -32 })).toEqual({ x: 50, y: -33 });
    expect(imageRunSize('', { x: -48, y: 32 })).toEqual({ x: -48, y: 32 });
  });

  it('drops an image that is zero on a side (:4211-4212, ERR_FAIL_COND)', () => {
    expect(imageRunSize('', { x: 48, y: 0 })).toBeNull();
    expect(imageRunSize('=50', { x: 48, y: 0 })).toBeNull();
  });

  it("neither dimension nor a region, naturalSize known: the texture's own size verbatim (:4150-4154, p_image->get_size())", () => {
    expect(imageRunSize('', { x: 64, y: 32 })).toEqual({ x: 64, y: 32 });
  });

  it('a region always wins over naturalSize, even when both are present (region reads BEFORE naturalSize is ever consulted)', () => {
    expect(imageRunSize(' region=0,0,80,40', { x: 999, y: 999 })).toEqual({ x: 80, y: 40 });
  });
});

describe('richTextLabelTextureSlots (rich_text_label.cpp:4120-4155 _get_image_size)', () => {
  it('requests an [img] with no width/height/region — every _get_image_size branch touching naturalSize', () => {
    const n = node({ text: '[img]a.png[/img]', bbcodeEnabled: true });
    expect(richTextLabelTextureSlots(n.node)).toEqual([{ key: 'a.png', ref: 'a.png' }]);
  });

  it('does not request an [img] with both width and height authored — naturalSize is never touched (:4121-4123)', () => {
    const n = node({ text: '[img=40x20]a.png[/img]', bbcodeEnabled: true });
    expect(richTextLabelTextureSlots(n.node)).toEqual([]);
  });

  it('does not request an [img] with a region — the region substitutes for naturalSize on every branch', () => {
    const n = node({ text: '[img region=0,0,80,40]a.png[/img]', bbcodeEnabled: true });
    expect(richTextLabelTextureSlots(n.node)).toEqual([]);
  });

  it('requests a lone width with no region — the height branch still needs naturalSize (:4126-4128)', () => {
    const n = node({ text: '[img=40]a.png[/img]', bbcodeEnabled: true });
    expect(richTextLabelTextureSlots(n.node)).toEqual([{ key: 'a.png', ref: 'a.png' }]);
  });

  it('dedupes repeated refs to one request', () => {
    const n = node({ text: '[img]a.png[/img] and again [img]a.png[/img]', bbcodeEnabled: true });
    expect(richTextLabelTextureSlots(n.node)).toEqual([{ key: 'a.png', ref: 'a.png' }]);
  });

  it('requests nothing when bbcode is disabled, even with [img]-shaped text', () => {
    const n = node({ text: '[img]a.png[/img]', bbcodeEnabled: false });
    expect(richTextLabelTextureSlots(n.node)).toEqual([]);
  });

  it('requests nothing for empty/absent text', () => {
    expect(richTextLabelTextureSlots(node({ bbcodeEnabled: true }).node)).toEqual([]);
  });
});

/** The paragraph at `FONT_SIZE`, wrapped at `boxWidthPx` (0 is unwrapped), as the solve and the painter shape it. */
const FONT_SIZE = 16;
/** default_theme.cpp:1217-1218 */
const NO_SEPARATIONS = { lineSpacingPx: 0, paragraphSeparationPx: 0 };
const ALL_FACES = resolveRichTextFaces(node({}), richTextStylesInUse(ALL_STYLES));

function shapeRuns(
  runs: Parameters<typeof shapeRichText>[0],
  options: {
    boxWidthPx?: number;
    autowrapMode?: EnumValue<typeof AutowrapMode>;
    faces?: ReturnType<typeof resolveRichTextFaces>;
    tabSize?: number;
    separations?: ReturnType<typeof richTextSeparations>;
  } = {}
): RichTextLayout {
  const { boxWidthPx = 0, autowrapMode = AutowrapMode.AUTOWRAP_OFF, faces = ALL_FACES } = options;
  return shapeRichText(runs, faces, {
    fontSizePx: FONT_SIZE,
    boxWidthPx,
    autowrapMode,
    tabSize: options.tabSize,
    ...(options.separations ?? NO_SEPARATIONS),
  });
}

function bareImageRun(widthPx: number) {
  return textRun({
    text: RICH_TEXT_LABEL_OBJECT_CHAR,
    fontSizePx: widthPx, // The placeholder shapes at the image width.
    image: { spec: {} as ParsedImgTag, sizePx: { x: widthPx, y: widthPx } },
  });
}

describe('styledTextRuns [hr]', () => {
  const NORMAL = 18;
  const ruleOf = (text: string, boxWidthPx?: number, defaultColor = WHITE) =>
    styledTextRuns(
      node({}),
      parsedProps({ text, bbcodeEnabled: true }),
      defaultColor,
      NORMAL,
      boxWidthPx
    ).find((run) => run.image?.spec.solid)!;

  it('is 90 percent of the box wide and 2px tall, centred, in the default colour (`:5955-5983`)', () => {
    const rule = ruleOf('[hr]', 200, { r: 0.5, g: 0.25, b: 0.125, a: 1 });
    expect(rule.image!.sizePx).toEqual({ x: 180, y: 2 });
    expect(rule.image!.spec.color).toEqual({ r: 0.5, g: 0.25, b: 0.125, a: 1 });
    expect(rule.alignment).toBe(1);
  });

  it('truncates a percent width to whole pixels, as `add_hr` sizes it through `int` (measured)', () => {
    expect(ruleOf('[hr width=33%]', 260).image!.sizePx.x).toBe(85);
  });

  it('sizes a missing width or height from the 2 x 2 icon, `_get_image_size` (`:4120-4157`)', () => {
    expect(ruleOf('[hr width=0 height=6]').image!.sizePx).toEqual({ x: 6, y: 6 });
    expect(ruleOf('[hr width=10 height=0]').image!.sizePx).toEqual({ x: 10, y: 10 });
    expect(ruleOf('[hr width=0 height=0]').image!.sizePx).toEqual({ x: 2, y: 2 });
  });

  it('reads color, falling back to the default colour for an invalid one (`:5967-5971`)', () => {
    expect(ruleOf('[hr color=#ff0000]').image!.spec.color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(ruleOf('[hr color=nope]').image!.spec.color).toEqual(WHITE);
  });

  it('takes the alignment of its own paragraph, whatever surrounds it', () => {
    expect(ruleOf('[right]a[hr align=left][/right]').alignment).toBe(0);
  });

  it('gives the shaper a placeholder one rule wide, which the text after it follows', () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: 'a[hr width=50]b', bbcodeEnabled: true }),
      WHITE,
      NORMAL
    );
    expect(runs.map((run) => run.text)).toEqual(['a\n', RICH_TEXT_LABEL_OBJECT_CHAR, 'b']);
    expect(runs[1]!.fontSizePx).toBe(50);
  });

  it("shapes the break after a rule in its newline's font, not at the rule's width (rich_text_label.cpp:643)", () => {
    const runs = styledTextRuns(
      node({}),
      parsedProps({ text: 'a[hr]\nb', bbcodeEnabled: true }),
      WHITE,
      FONT_SIZE,
      260
    );
    const ruleLine = shapeRuns(runs).lines[1]!;
    expect([ruleLine.ascentPx, ruleLine.descentPx]).toEqual([18, 5]);
  });
});

describe('shapeRichText — an [img] placeholder', () => {
  it.each([24, 100, 33.5, 21, 1])(
    'advances by exactly the %dpx image width, rounded to the nearest 1/64px',
    (width) => {
      const [glyph] = shapeRuns([bareImageRun(width)]).lines[0]!.glyphs;
      expect(glyph!.advance).toBe(width);
    }
  );

  it.each(['montserrat-semibold-subset.ttf', 'noto-sans-regular-subset.ttf'])(
    'advances by the image width in %s, whose run shaping maps no glyph to the placeholder',
    (font) => {
      const faces = { ...ALL_FACES, normal: sfntFace(fixtureSfnt(font)) };
      const glyphs = shapeRuns([textRun({ text: 'a', fontSizePx: FONT_SIZE }), bareImageRun(40)], { faces })
        .lines[0]!.glyphs;
      expect(glyphs[1]!.advance).toBe(40);
    }
  );

  it('takes the normal face without embolden or skew, even beside a bold run', () => {
    const glyphs = shapeRuns([textRun({ text: 'b', bold: true, fontSizePx: FONT_SIZE }), bareImageRun(24)])
      .lines[0]!.glyphs;
    const faces = ALL_FACES;
    expect([
      glyphs[0]!.fontMetrics,
      glyphs[1]!.fontMetrics?.embolden ?? 0,
      glyphs[1]!.fontMetrics?.skew ?? 0,
    ]).toEqual([faces.bold, 0, 0]);
  });

  it('advances by the image width in a face at a variable-font instance', () => {
    const WGHT_TAG = 0x77676874;
    const outlines = {
      glyphIndex: () => 5,
      advanceAtInstance: () => 999 * 64,
    } as unknown as FontMetrics['outlines'];
    const instanced = withVariation(OPEN_SANS_FONT_METRICS, {
      opentype: new Map([[WGHT_TAG, 700]]),
      outlines,
    });
    const faces = { ...ALL_FACES, normal: instanced };
    expect(shapeRuns([bareImageRun(24)], { faces }).lines[0]!.glyphs[0]!.advance).toBe(24);
  });

  it('draws the placeholder in the face with its outlines and no variation', () => {
    const outlines = { glyphIndex: () => 5, glyphContours: () => null };
    const instanced = withVariation(OPEN_SANS_FONT_METRICS, {
      embolden: 1.2,
      skew: 0.2,
      opentype: new Map([[0x77676874, 700]]),
      outlines,
    });
    const faces = { ...ALL_FACES, normal: instanced };
    const placeholder = shapeRuns([bareImageRun(24)], { faces }).lines[0]!.glyphs[0]!.fontMetrics!;
    expect(['opentype', 'embolden', 'skew'].filter((field) => Object.hasOwn(placeholder, field))).toEqual([]);
    expect(placeholder).toMatchObject({ embolden: 0, skew: 0, opentype: undefined, outlines });
  });

  it('suppresses kerning on either side of the placeholder', () => {
    const kerned = { ...OPEN_SANS_FONT_METRICS, getKerningAdjustmentUnits: () => 100 };
    const faces = { ...ALL_FACES, normal: kerned };
    const advanceOfA = (text: string) =>
      shapeRuns([textRun({ text, fontSizePx: FONT_SIZE })], { faces }).lines[0]!.glyphs[0]!.advance;
    const [before] = shapeRuns([textRun({ text: 'A', fontSizePx: FONT_SIZE }), bareImageRun(24)], { faces })
      .lines[0]!.glyphs;
    expect(advanceOfA('AV')).not.toBe(before!.advance);
    expect(advanceOfA('A')).toBe(before!.advance);
  });
});

describe('shapeRichText — faces and sizes by character', () => {
  const faces = ALL_FACES;

  it("shapes each character at its own run's size, in concatenation order", () => {
    const glyphs = shapeRuns([
      textRun({ text: 'ab', fontSizePx: 18 }),
      textRun({ text: 'CD', bold: true, fontSizePx: 16 }),
    ]).lines[0]!.glyphs;
    const at18 = shapeRuns([textRun({ text: 'ab', fontSizePx: 18 })]).lines[0]!.glyphs;
    expect([glyphs[0]!.advance, glyphs[1]!.advance]).toEqual(at18.slice(0, 2).map((g) => g.advance));
  });

  it("shapes each character in its own run's face: normal, bold, italics and bold italics", () => {
    const glyphs = shapeRuns([
      textRun({ text: 'a', fontSizePx: 16 }),
      textRun({ text: 'b', bold: true, fontSizePx: 16 }),
      textRun({ text: 'c', italic: true, fontSizePx: 16 }),
      textRun({ text: 'd', bold: true, italic: true, fontSizePx: 16 }),
    ]).lines[0]!.glyphs;
    expect(glyphs.slice(0, 4).map((g) => g.fontMetrics)).toEqual([
      faces.normal,
      faces.bold,
      faces.italic,
      faces.boldItalic,
    ]);
    expect(glyphs[1]!.fontMetrics!.embolden).toBe(1.2);
  });

  it('shapes nothing for an empty run list', () => {
    expect(shapeRuns([]).lines[0]!.glyphs).toEqual([]);
  });
});

describe('layoutRichTextRuns', () => {
  const BLACK = { r: 0, g: 0, b: 0, a: 1 };

  function shape(
    text: string,
    boxWidthPx = 0,
    autowrapMode: EnumValue<typeof AutowrapMode> = AutowrapMode.AUTOWRAP_OFF
  ): RichTextLayout {
    const layout = shapeText(text, { fontSizePx: FONT_SIZE, boxWidthPx, autowrapMode, lineSpacingPx: 0 });
    return { ...layout, paragraphSeparationPx: 0 };
  }

  it('returns no placements for empty text (one line, zero glyphs, nothing to attribute)', () => {
    expect(layoutRichTextRuns([], shape(''))).toEqual([]);
  });

  it('a single run spanning one whole (unwrapped) line produces exactly one placement carrying every glyph', () => {
    const runs = [textRun({ text: 'AB', fontSizePx: FONT_SIZE })];
    const layout = shape('AB');
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements).toHaveLength(1);
    expect(placements[0]!.lineIndex).toBe(0);
    expect(placements[0]!.color).toEqual(WHITE);
    expect(placements[0]!.layout.lines[0]!.glyphs.map((g) => g.char)).toEqual(['A', 'B']);
  });

  it('two runs on the same unwrapped line produce two placements, each carrying only its own glyphs, in source order', () => {
    const runs = [
      textRun({ text: 'plain', fontSizePx: FONT_SIZE }),
      textRun({ text: 'BOLD', bold: true, color: BLACK, fontSizePx: FONT_SIZE }),
    ];
    const layout = shape('plainBOLD');
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements).toHaveLength(2);
    expect(placements[0]!.layout.lines[0]!.glyphs.map((g) => g.char)).toEqual(['p', 'l', 'a', 'i', 'n']);
    expect(placements[1]!.color).toEqual(BLACK);
    expect(placements[1]!.layout.lines[0]!.glyphs.map((g) => g.char)).toEqual(['B', 'O', 'L', 'D']);
  });

  it("gives a run beside a larger one a raster from the line's ascent down to the run's own descent", () => {
    const runs = [
      textRun({ text: 'small', fontSizePx: FONT_SIZE }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: FONT_SIZE * 3 }),
    ];
    const [small, bold] = layoutRichTextRuns(runs, shapeRuns(runs));
    // The line's ascent ceil(2189*48/2048) = 52, plus ceil(600*16/2048) = 5 or ceil(600*48/2048) = 15.
    expect([small!.layout.heightPx, bold!.layout.heightPx]).toEqual([57, 67]);
  });

  it("draws each placement in the face its glyphs were shaped in: the run's bold or italics face, not the paragraph's", () => {
    const runs = [
      textRun({ text: 'plain', fontSizePx: FONT_SIZE }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: FONT_SIZE }),
      textRun({ text: 'ital', italic: true, fontSizePx: FONT_SIZE }),
    ];
    const placements = layoutRichTextRuns(runs, shapeRuns(runs));
    expect(placements.map((p) => p.layout.fontMetrics)).toEqual([
      ALL_FACES.normal,
      ALL_FACES.bold,
      ALL_FACES.italic,
    ]);
  });

  it("takes a line's ascent and descent from each run's OWN face, so a taller bold_font makes a taller line (text_server_adv.cpp:5486-5487)", () => {
    const tallFace: FontMetrics = {
      ...OPEN_SANS_FONT_METRICS,
      ascent: 4096,
      descent: 1024,
      getGlyphAdvanceUnits: (ch) => OPEN_SANS_FONT_METRICS.getGlyphAdvanceUnits(ch),
      getKerningAdjustmentUnits: () => 0,
    };
    const faces = { ...ALL_FACES, bold: tallFace };
    const runs = [
      textRun({ text: 'plain', fontSizePx: FONT_SIZE }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: FONT_SIZE }),
    ];
    const placements = layoutRichTextRuns(runs, shapeRuns(runs, { faces }));
    // ceil(4096 * 16 / 2048) = 32 above the baseline: both runs share it.
    expect(placements.map((p) => p.layout.lines[0]!.ascentPx)).toEqual([32, 32]);
  });

  it("a run's layout is wide enough for its glyphs, which keep their line-origin x (a canvas painter sizes its raster from it)", () => {
    const runs = [
      textRun({ text: 'plain ', fontSizePx: FONT_SIZE }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: FONT_SIZE }),
    ];
    const placements = layoutRichTextRuns(runs, shape('plain BOLD'));

    for (const { layout } of placements) {
      const lastGlyph = layout.lines[0]!.glyphs.at(-1)!;
      expect(layout.widthPx).toBe(lastGlyph.x + lastGlyph.advance);
    }
  });

  it("carries the paragraph's underline metrics on an underlined placement only", () => {
    const runs = [
      textRun({ text: 'plain', fontSizePx: FONT_SIZE }),
      textRun({ text: 'ULINE', underline: true, fontSizePx: FONT_SIZE }),
    ];
    const layout = shape('plainULINE');
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements).toHaveLength(2);
    expect(placements[0]!.underline).toBeNull();
    expect(placements[1]!.underline).not.toBeNull();
  });

  it('a single run whose text WRAPS across two lines produces one placement per line, in its face on both', () => {
    const runs = [textRun({ text: 'AAAA BBBB', bold: true, fontSizePx: FONT_SIZE })];
    // Narrow enough that 'AAAA' and 'BBBB' land on separate lines (see textLayout.test.ts's own break-point fixtures for this shape).
    const layout = shapeRuns(runs, { boxWidthPx: 60, autowrapMode: AutowrapMode.AUTOWRAP_WORD });
    expect(layout.lines.length).toBeGreaterThan(1);
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements).toHaveLength(layout.lines.length);
    expect(new Set(placements.map((p) => p.lineIndex))).toEqual(new Set(layout.lines.map((_, i) => i)));
    for (const p of placements) expect(p.layout.fontMetrics).toBe(ALL_FACES.bold);
  });

  it('a style change exactly at a wrap boundary keeps each line single-run (no spurious split within a line)', () => {
    const runs = [
      textRun({ text: 'AAAA ', bold: true, fontSizePx: FONT_SIZE }),
      textRun({ text: 'BBBB', fontSizePx: FONT_SIZE }),
    ];
    const layout = shape('AAAA BBBB', 60, AutowrapMode.AUTOWRAP_WORD);
    const placements = layoutRichTextRuns(runs, layout);
    // Every placement's glyphs come from exactly one of the two runs.
    for (const p of placements) {
      const chars = visualChars(p.layout.lines[0]!);
      expect(chars === 'AAAA' || chars === 'BBBB').toBe(true);
    }
  });

  it("carries each run's OWN fontSizePx through to its placement, independent of the OTHER run's size", () => {
    const runs = [
      textRun({ text: 'plain', fontSizePx: 18 }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: 16 }),
    ];
    const layout = shape('plainBOLD');
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements[0]!.fontSizePx).toBe(18);
    expect(placements[1]!.fontSizePx).toBe(16);
  });

  it("(regression) each placement echoes the PARENT layout's fontMetrics/linePitchPx — TextRunMesh.tsx dispatches paint by layout.fontMetrics.kind, so an omitted value here would silently force every run onto the painter of the bundled face", () => {
    const runs = [textRun({ text: 'AB', fontSizePx: FONT_SIZE })];
    const layout = shape('AB');
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements[0]!.layout.fontMetrics).toBe(layout.fontMetrics);
    expect(placements[0]!.layout.linePitchPx).toBe(layout.linePitchPx);
  });

  it("anchors EVERY run on a line at that LINE's own baseline — the MAX ascent over the fonts on it, not each run's own — so a 16px run and an 18px run on one line share one baseline", () => {
    // `text_server_adv.cpp:5486` (`_shape_substr`):
    // `p_new_sd->ascent = MAX(p_new_sd->ascent, MAX(cached_font_ascent + ..., -gl.y_off))`
    // over the line's glyphs, and `rich_text_label.cpp:1055`'s `off.y += l_ascent`
    // applies once per line, so both runs share one baseline.
    const runs = [
      textRun({ text: 'plain', fontSizePx: 18 }),
      textRun({ text: 'BOLD', bold: true, fontSizePx: 16 }),
    ];
    const placements = layoutRichTextRuns(runs, shapeRuns(runs));
    const lineAscent = getFontAscentPx(OPEN_SANS_FONT_METRICS, 18); // 20, the larger of the two.
    expect(placements[0]!.layout.lines[0]!.ascentPx).toBe(lineAscent);
    expect(placements[1]!.layout.lines[0]!.ascentPx).toBe(lineAscent);
    expect(getFontAscentPx(OPEN_SANS_FONT_METRICS, 16)).not.toBe(lineAscent);
  });

  it("steps each line's own top by THAT line's ascent+descent, not one paragraph-wide pitch — a line carrying an 18px run is 26 tall where a 16px-only line is 23", () => {
    // 'AAAA' at 18 wraps onto its own line, 'BBBB' at 16 onto the next
    // (same break-point shape as the wrap fixtures above).
    const runs = [textRun({ text: 'AAAA ', fontSizePx: 18 }), textRun({ text: 'BBBB', fontSizePx: 16 })];
    const layout = shapeRuns(runs, { boxWidthPx: 60, autowrapMode: AutowrapMode.AUTOWRAP_WORD });
    expect(layout.lines).toHaveLength(2);

    // ceil(2189*18/2048)=20, ceil(600*18/2048)=6; ceil(2189*16/2048)=18, ceil(600*16/2048)=5.
    const placements = layoutRichTextRuns(runs, layout);
    expect(placements.map((p) => p.lineTopPx)).toEqual([0, 20 + 6]);
    expect(placements[0]!.layout.lines[0]!.ascentPx).toBe(20);
    expect(placements[1]!.layout.lines[0]!.ascentPx).toBe(18);

    // Bottom-aligned in 100px, the block starts 100 - (26 + 23) down: the second line's descent is 5.
    const bottom = layoutRichTextRuns(runs, layout, {
      boxWidthPx: 0,
      boxHeightPx: 100,
      verticalAlignment: 2,
    });
    expect(bottom.map((p) => p.lineTopPx)).toEqual([51, 51 + 26]);
  });

  // `_draw_line` measures `text_buf->get_line_size(line).x` (`rich_text_label.cpp:984`,
  // `text_paragraph.cpp:773-779`), `Size2(sd->width, ...).ceil()` (`text_server_adv.cpp:7524-7537`).
  // The box is an `int p_width` (`rich_text_label.h:672,678`), so only a
  // fractional box width tells the ceiled measure from the raw one.
  describe('line measure (rich_text_label.cpp:984,1000-1014)', () => {
    // "Threat level" at 16px: raw pen advance 91.03125, ceiled 92, both from the
    // running engine (`textLayout.test.ts`'s advance table).
    const TEXT = 'Threat level';
    const BOX_WIDTH_PX = 201.5;

    function offsetAt(alignment: number): number {
      const runs = [textRun({ text: TEXT, fontSizePx: FONT_SIZE, alignment })];
      const layout = shape(TEXT);
      expect(layout.lines[0]!.widthPx).toBe(91.03125);
      const placements = layoutRichTextRuns(runs, layout, {
        boxWidthPx: BOX_WIDTH_PX,
        boxHeightPx: 40,
        horizontalAlignment: alignment,
      });
      return placements[0]!.lineOffsetXPx;
    }

    it('RIGHT lands at `width - length` with BOTH terms whole - trunc(201.5) - ceil(91.03125) = 109, not floor(201.5 - 91.03125)', () => {
      expect(offsetAt(2)).toBe(109);
    });

    it('CENTER lands at `Math::floor((width - length) / 2.0)` over those same whole terms - floor((201 - 92) / 2) = 54', () => {
      expect(offsetAt(1)).toBe(54);
    });
  });
  describe('[img]', () => {
    const CENTER_CENTER: ParsedImageAlignment = { imagePoint: 'center', textPoint: 'center' };
    /** A bottom-aligned 100px box: a line's top lands at 100 minus its ascent plus descent. */
    const BOTTOM_OF_100 = { boxWidthPx: 0, boxHeightPx: 100, verticalAlignment: 2 };
    const TEXT_RUN = textRun({ text: 'hi', fontSizePx: FONT_SIZE });

    function imageRun(widthPx: number, heightPx: number, alignment: ParsedImageAlignment = CENTER_CENTER) {
      return textRun({
        text: RICH_TEXT_LABEL_OBJECT_CHAR,
        fontSizePx: widthPx, // carries the width: imageObjectFontMetrics.
        image: {
          spec: {
            path: 'a.png',
            width: widthPx,
            height: heightPx,
            widthInPercent: false,
            heightInPercent: false,
            color: WHITE,
            region: undefined,
            pad: false,
            tooltip: '',
            altText: '',
            alignment,
          },
          sizePx: { x: widthPx, y: heightPx },
        },
      });
    }

    it("an image-only line places the quad at the line's own top-left, sized exactly to sizePx", () => {
      const runs = [imageRun(10, 10)];
      const layout = shapeRuns(runs);
      const placements = layoutRichTextRuns(runs, layout);
      expect(placements).toHaveLength(1);
      expect(placements[0]!.image).toEqual({
        spec: runs[0]!.image!.spec,
        xPx: 0,
        yPx: 0,
        widthPx: 10,
        heightPx: 10,
      });
    });

    it('an image-only line has no text ascent or descent, so a center/center image straddles the baseline h/2 either side', () => {
      const runs = [imageRun(10, 10)];
      const placements = layoutRichTextRuns(runs, shapeRuns(runs), BOTTOM_OF_100);
      expect(placements[0]!.layout.lines[0]!.ascentPx).toBe(5);
      expect(placements[0]!.lineTopPx).toBe(100 - 10);
    });

    // TextServerAdvanced::_realign (text_server_adv.cpp:5189-5254, horizontal arm) against the
    // 16px text's ascent 18 and descent 5: yPx is the line ascent plus the image's top offset.
    describe('a 10px image beside 16px text, by InlineAlignment', () => {
      function imageTop(alignment: ParsedImageAlignment): number {
        const runs = [{ ...TEXT_RUN }, imageRun(10, 10, alignment)];
        const placements = layoutRichTextRuns(runs, shapeRuns(runs));
        return placements.find((p) => p.image)!.image!.yPx;
      }

      it("center/center: the image's own vertical centre sits on the text box's own vertical centre", () => {
        // y = (-ascent+descent)/2, then -= size.y/2 (CENTER_TO).
        expect(imageTop(CENTER_CENTER)).toBe(18 + ((-18 + 5) / 2 - 5));
      });

      it("top/top: the image's own top sits at the text's own ascent line (TOP_TO is a NOP, y = -ascent)", () => {
        expect(imageTop({ imagePoint: 'top', textPoint: 'top' })).toBe(18 - 18);
      });

      it("bottom/bottom: the image's own bottom sits at the text's own descent line (y = descent, then -= size.y)", () => {
        expect(imageTop({ imagePoint: 'bottom', textPoint: 'bottom' })).toBe(18 + (5 - 10));
      });

      it("top/baseline: the image's own top sits ON the baseline (y = 0, TOP_TO NOP)", () => {
        expect(imageTop({ imagePoint: 'top', textPoint: 'baseline' })).toBe(18);
      });
    });

    it("a small (10px) centered image on a line with 16px text does not grow the line — it fits entirely within the text's own ascent/descent", () => {
      const runs = [textRun({ text: 'hi', fontSizePx: FONT_SIZE }), imageRun(10, 10)];
      const layout = shapeRuns(runs);
      // ascentPx=18, descentPx=5 at 16px (getFontAscentPx(OPEN_SANS,16), fontMetrics.ts's own formula).
      const placements = layoutRichTextRuns(runs, layout, BOTTOM_OF_100);
      expect(placements[0]!.layout.lines[0]!.ascentPx).toBe(18);
      expect(placements[0]!.lineTopPx).toBe(100 - (18 + 5));
    });

    it("a large (40px) centered image on a 16px text line GROWS the line beyond the text's own ascent/descent", () => {
      const runs = [textRun({ text: 'hi', fontSizePx: FONT_SIZE }), imageRun(40, 40)];
      const layout = shapeRuns(runs);
      // yOffset = (-18+5)/2 - 20 = -26.5; ascent = max(18, 26.5) = 26.5; descent = max(5, -26.5+40) = 13.5.
      const placements = layoutRichTextRuns(runs, layout, BOTTOM_OF_100);
      expect(placements[0]!.layout.lines[0]!.ascentPx).toBe(26.5);
      expect(placements[0]!.lineTopPx).toBe(100 - (26.5 + 13.5));
      const imagePlacement = placements.find((p) => p.image)!;
      expect(imagePlacement.image!.yPx).toBe(26.5 - 26.5); // ascentPx + yOffset
    });

    it(
      'a 100px image forces its OWN line once it no longer fits beside its neighbours — at boxWidthPx 130 "Hi ' +
        RICH_TEXT_LABEL_OBJECT_CHAR +
        '" (Hi + the image) still shares one line with "Bye" wrapping to a second; at 110 the SAME image needs a line of its own, ' +
        'a THIRD line — the transition is driven entirely by the DECORATED width (an unresolved run would use the average-glyph fallback, ~9px, and never force it)',
      () => {
        const runs = [
          textRun({ text: 'Hi ', fontSizePx: FONT_SIZE }),
          imageRun(100, 10),
          textRun({ text: ' Bye', fontSizePx: FONT_SIZE }),
        ];
        const fitsBeside = shapeRuns(runs, { boxWidthPx: 130, autowrapMode: AutowrapMode.AUTOWRAP_WORD });
        expect(fitsBeside.lines.map((l) => l.text)).toEqual([`Hi ${RICH_TEXT_LABEL_OBJECT_CHAR}`, 'Bye']);

        const ownLine = shapeRuns(runs, { boxWidthPx: 110, autowrapMode: AutowrapMode.AUTOWRAP_WORD });
        expect(ownLine.lines.map((l) => l.text)).toEqual(['Hi', RICH_TEXT_LABEL_OBJECT_CHAR, 'Bye']);

        const placements = layoutRichTextRuns(runs, ownLine);
        expect(placements.map((p) => p.lineIndex)).toEqual([0, 1, 2]);
        expect(placements[1]!.image).toBeDefined();
      }
    );
  });
});

describe('the underline metrics of a placement', () => {
  // Open Sans's upos/uthk at 16px and 18px, as Godot 4.6.3 measures them
  // (`ThemeDB.fallback_font.get_underline_position`): 125 and 50 units, rounded to 1/64 px.
  const METRICS_16 = { positionPx: 0.984375, thicknessPx: 0.390625 };
  const METRICS_18 = { positionPx: 1.09375, thicknessPx: 0.4375 };

  const underlinesOf = (runs: StyledTextRun[]) =>
    layoutRichTextRuns(runs, shapeRuns(runs)).flatMap((placement) =>
      placement.underline ? [placement.underline] : []
    );

  // A line's shaped substring inherits the paragraph's upos/uthk (text_server_adv.cpp:5310-5311),
  // unlike ascent and descent, which are recomputed per line.
  it("is the max over every run in the paragraph, not the underlined run's own size", () => {
    const runs = [
      textRun({ text: 'big', bold: true, fontSizePx: 18 }),
      textRun({ text: 'small', underline: true, fontSizePx: 16 }),
    ];
    expect(underlinesOf(runs)).toEqual([METRICS_18]);
  });

  // `upos` and `uthk` belong to each paragraph's own shaped text (`rich_text_label.cpp:1053-1054`).
  it("takes each paragraph's metrics from that paragraph's runs only", () => {
    const underlines = underlinesOf([
      textRun({ text: 'small\n', underline: true, fontSizePx: 16 }),
      textRun({ text: 'big', underline: true, fontSizePx: 18 }),
    ]);
    expect(underlines[0]).toEqual(METRICS_16);
    expect(underlines.at(-1)).toEqual(METRICS_18);
  });

  // An `[img]` is an inline object, not a font span, so it adds nothing to the max
  // (`text_server_adv.cpp:7174-7175` reads only the spans' fonts).
  it('leaves an [img] run out of the max', () => {
    const runs = [
      textRun({ text: 'a', underline: true, fontSizePx: 16 }),
      textRun({
        text: RICH_TEXT_LABEL_OBJECT_CHAR,
        fontSizePx: 200,
        image: {
          spec: { alignment: { imagePoint: 'center', textPoint: 'center' } } as ParsedImgTag,
          sizePx: { x: 200, y: 200 },
        },
      }),
    ];
    expect(underlinesOf(runs)[0]).toEqual(METRICS_16);
  });

  // `_font_get_underline_position` of each span's own font (`text_server_adv.cpp:1517-1518`).
  it("takes a scene font's own underline, not the bundled font's", () => {
    const bold = {
      ...OPEN_SANS_FONT_METRICS,
      unitsPerEm: 1000,
      underlinePosition: -250,
      underlineThickness: 100,
    };
    const runs = [
      textRun({ text: 'plain ', fontSizePx: 16 }),
      textRun({ text: 'bold', bold: true, underline: true, fontSizePx: 16 }),
    ];
    const placements = layoutRichTextRuns(runs, shapeRuns(runs, { faces: { ...ALL_FACES, bold } }));
    expect(placements.flatMap((placement) => placement.underline ?? [])).toEqual([
      { positionPx: 4, thicknessPx: 1.59375 },
    ]);
  });
});

describe('underlineRectPx', () => {
  // -(-100 - 50/2)*16/2048 and 50*16/2048: one paragraph's upos/uthk at 16px.
  const METRICS_16 = { positionPx: 0.9765625, thicknessPx: 0.390625 };
  // -(-100 - 50/2)*18/2048 and 50*18/2048: the same paragraph at 18px.
  const METRICS_18 = { positionPx: 1.0986328125, thicknessPx: 0.439453125 };
  const GLYPHS = [
    { char: 'u', x: 10, advance: 5, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
    { char: 'l', x: 15, advance: 8, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
  ];

  it(
    "lands the whole rule on ONE pixel row — the row Godot's own hard-edged, un-antialiased " +
      'draw_line quad covers. At a line ascent of 18 the 16px stroke centre is 18+0.9765625 and the ' +
      'quad spans 18.4765625..19.4765625 (rich_text_label.cpp:1243-1244: MAX(1.0, uth) floors ' +
      '0.390625 to a 1px width, centred on the segment), which contains exactly one pixel centre, 18.5.',
    () => {
      const rect = underlineRectPx(GLYPHS, 18, METRICS_16, 1, VECTOR2_ZERO);
      expect(rect).not.toBeNull();
      expect(rect!.topPx).toBe(18);
      expect(rect!.heightPx).toBe(1);
    }
  );

  it('is one row LOWER at 18px, where the same quad spans 18.5986..19.5986 and the only centre inside it is 19.5 — the half-a-stroke rebase (sfobjs.c:1424-1425) is what decides which of the two rows, so dropping it moves the rule visibly', () => {
    const rect = underlineRectPx(GLYPHS, 18, METRICS_18, 1, VECTOR2_ZERO);
    expect(rect!.topPx).toBe(19);
    expect(rect!.heightPx).toBe(1);
  });

  it("tracks the line's own baseline exactly — the same offset from it at every line ascent, the invariant a fractional line origin would break", () => {
    for (const ascentPx of [17, 18, 20, 26]) {
      expect(underlineRectPx(GLYPHS, ascentPx, METRICS_16, 1, VECTOR2_ZERO)!.topPx).toBe(ascentPx);
    }
  });

  it('scales the stroke by the theme base scale before the 1 px floor (rich_text_label.cpp:1243): at scale 2 and 32 px, 0.78125 grows to 1.5625 and covers two rows', () => {
    const rect = underlineRectPx(GLYPHS, 35, { positionPx: 1.953125, thicknessPx: 0.78125 }, 2, VECTOR2_ZERO);
    expect(rect!.topPx).toBe(36);
    expect(rect!.heightPx).toBe(2);
  });

  it('snaps a genuinely thick rule to every row its quad covers, never to a fixed 1: a 3px stroke centred at 18.9765625 spans 17.4765625..20.4765625, whose covered centres are 17.5, 18.5 and 19.5 (20.5 falls outside)', () => {
    const rect = underlineRectPx(GLYPHS, 18, { positionPx: 0.9765625, thicknessPx: 3 }, 1, VECTOR2_ZERO);
    expect(rect!.topPx).toBe(17);
    expect(rect!.heightPx).toBe(3);
  });

  it("snaps the x extent the same way — the run's first glyph pen x through its last glyph's pen x + advance, rounded out to the columns the quad's own centres fall in", () => {
    const rect = underlineRectPx(
      [
        {
          char: 'u',
          x: 10.4,
          advance: 4.8,
          fontMetrics: OPEN_SANS_FONT_METRICS,
          fontSizePx: 16,
        },
        { char: 'l', x: 15.2, advance: 8, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      ],
      18,
      METRICS_16,
      1,
      VECTOR2_ZERO
    );
    // ceil(10.4-0.5)=10 .. ceil(23.2-0.5)-1=22: columns 10..22 inclusive.
    expect(rect!.x0).toBe(10);
    expect(rect!.x1).toBe(23);
  });

  it('covers the columns the stroke has in the control, where the text rect starts at a fraction', () => {
    // 16.75 to 29.75 covers the columns 17 to 29, which stand 10.25 to 23.25 past 6.75.
    const rect = underlineRectPx(GLYPHS, 18, METRICS_16, 1, { x: 6.75, y: 0 });
    expect([rect!.x0, rect!.x1]).toEqual([10.25, 23.25]);
  });

  it('covers the row the stroke has in the control, where the line starts at a fraction', () => {
    // 4.75 + 18.4765625 = 23.2265625 to 24.2265625 covers row 23, which stands 18.25 past 4.75.
    const rect = underlineRectPx(GLYPHS, 18, METRICS_16, 1, { x: 0, y: 4.75 });
    expect([rect!.topPx, rect!.heightPx]).toEqual([18.25, 1]);
  });

  it('returns null for an empty glyph list (nothing to underline)', () => {
    expect(underlineRectPx([], 18, METRICS_16, 1, VECTOR2_ZERO)).toBeNull();
  });
});

/**
 * `fit_content`'s width is `get_content_width` (`rich_text_label.cpp`), a max of
 * `TS->shaped_text_get_size(lines_rid[i])` (`text_paragraph.cpp:601-608`), ceiled
 * (`text_server_adv.cpp:7524-7537`). In Godot, "Master volume" reports
 * `get_combined_minimum_size()` (116, 23), not its 115.84375 pen advance.
 */
describe('richTextLabelMinimumSize — the shaped extent is ceiled (text_server_adv.cpp:7524-7537)', () => {
  it("reports Godot's own whole-pixel 116 for a fit_content, non-wrapping 'Master volume'", () => {
    const result = richTextLabelMinimumSize(
      node({ fitContent: true, text: 'Master volume', autowrapMode: 0 }),
      ctx()
    );
    expect(result.x).toBe(116);
  });

  it('leaves the 1px autowrap width floor alone — that branch never reads a shaped size', () => {
    const result = richTextLabelMinimumSize(
      node({ fitContent: true, text: 'Master volume', autowrapMode: 2 }),
      ctx()
    );
    expect(result.x).toBe(1);
  });
});

/**
 * `horizontal_alignment`, `vertical_alignment` and the `[center]`/`[right]`/
 * `[left]`/`[fill]` tags. RichTextLabel aligns in `_draw_line`, not
 * `TextParagraph::draw` (`scene/resources/text_paragraph.cpp:989-1023`), and
 * floors where Label truncates. Synthetic line widths keep this off font metrics.
 */
describe('RichTextLabel paragraph alignment', () => {
  describe('styledTextRuns alignment, _find_alignment (rich_text_label.cpp:3492-3505)', () => {
    function alignmentOf(text: string, horizontalAlignment: number | undefined): number {
      const props = { text, bbcodeEnabled: true, horizontalAlignment } as RichTextLabelProperties;
      // A nested paragraph tag ends the line its outer tag opened, so the text is the last run.
      return styledTextRuns(node({}), props, WHITE, 16).at(-1)!.alignment;
    }

    it('falls back to the node property when no paragraph tag is open', () => {
      expect(alignmentOf('x', 2)).toBe(2);
      // `default_alignment` is HORIZONTAL_ALIGNMENT_LEFT (`:580`).
      expect(alignmentOf('x', undefined)).toBe(0);
    });

    it('takes the INNERMOST paragraph tag, overriding the property', () => {
      // `_find_alignment` walks OUTWARD from the item and returns the first
      // ITEM_PARAGRAPH it meets, so the last-opened tag wins.
      expect(alignmentOf('[center]x[/center]', 2)).toBe(1);
      expect(alignmentOf('[center][right]x[/right][/center]', 0)).toBe(2);
      expect(alignmentOf('[right][left]x[/left][/right]', 1)).toBe(0);
      expect(alignmentOf('[fill]x[/fill]', 0)).toBe(3);
    });

    // rich_text_label.cpp:598,4106-4108
    it('takes the property on a line that a styling tag opens before the paragraph tag', () => {
      expect(alignmentOf('[b][center]x[/center][/b]', 2)).toBe(2);
      expect(alignmentOf('[b][center]x\ny[/center][/b]', 2)).toBe(1);
      expect(alignmentOf('[b][right][img=8x8]a.png[/img][/right][/b]', 0)).toBe(0);
      expect(alignmentOf('[b][hr align=right][/b]', 0)).toBe(0);
    });

    it('ignores a styling tag — only the four push_paragraph tags carry an alignment', () => {
      // `[b]`/`[u]`/`[color]` are `push_bold`/`push_underline`/`push_color`,
      // not `push_paragraph`, so none creates an ITEM_PARAGRAPH.
      expect(alignmentOf('[b][u][color=red]x[/color][/u][/b]', 2)).toBe(2);
    });
  });

  /** One 16px run of `text` at `alignment`, shaped unwrapped. */
  function singleRun(text: string, alignment: number, tabStopsPx?: number[]) {
    const runs = [textRun({ text, fontSizePx: 16, alignment })];
    const layout = shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      tabStopsPx,
    });
    return { runs, layout: { ...layout, paragraphSeparationPx: 0 } };
  }

  // In Godot, "Hello" in a 300x150 RichTextLabel inks x 1..38, 131..168 and 261..298
  // for LEFT, CENTER and RIGHT: `floor((300-40)/2)` and `300-40`.
  describe('layoutRichTextRuns line offset (rich_text_label.cpp:1000-1014)', () => {
    // "Threat level" at 16px shapes to a ceiled line width of 92 (`textLayout.test.ts`).
    function offsetX(alignment: number, boxWidthPx: number): number {
      const { runs, layout } = singleRun('Threat level', alignment);
      return layoutRichTextRuns(runs, layout, { boxWidthPx, boxHeightPx: TALL_BOX_PX })[0]!.lineOffsetXPx;
    }

    it('leaves LEFT at the box origin', () => {
      expect(offsetX(0, 200)).toBe(0);
    });

    it('floors half the slack for CENTER', () => {
      // `ofs.x += Math::floor((l_width - length) / 2.0)`: one floor, where
      // Label truncates twice.
      expect(offsetX(1, 200)).toBe(54);
      expect(offsetX(1, 201)).toBe(54);
      expect(offsetX(1, 203)).toBe(55);
    });

    it('takes the whole slack for RIGHT', () => {
      expect(offsetX(2, 200)).toBe(108);
    });

    // rich_text_label.cpp:984,1008,1012,1155,1508
    it.each([
      ['RIGHT', 2, 'left\tright', -99999776, [232, 238.90625, 243.375, 252.25, 262.421875]],
      [
        'CENTER',
        1,
        'left\tmiddle\tright',
        -99999888,
        [120, 135.265625, 139.734375, 149.703125, 159.671875, 164.140625],
      ],
    ])('sums the pens of a far %s line in 32-bit float', (_name, alignment, text, offsetXPx, pensPx) => {
      const { runs, layout } = singleRun(text, alignment, [1e8]);
      const [placement] = layoutRichTextRuns(runs, layout, { boxWidthPx: 260, boxHeightPx: TALL_BOX_PX });
      const pastTheTab = placement!.layout.lines[0]!.glyphs.slice(5, 5 + pensPx.length);
      expect(placement!.lineOffsetXPx).toBe(offsetXPx);
      expect(pastTheTab.map((glyph) => glyph.x)).toEqual(pensPx);
    });

    // rich_text_label.cpp:597,993,1008,1012
    it.each([
      ['LEFT', 0, 10.25],
      ['CENTER', 1, 58.25],
      ['RIGHT', 2, 108],
    ])(
      'keeps the fraction of an indent of 10.25 px: a %s (%i) line starts at %d',
      (_name, alignment, startPx) => {
        const { runs, layout } = singleRun('Threat level', alignment);
        const lines = layout.lines.map((line) => ({ ...line, indentPx: 10.25 }));
        const box = { boxWidthPx: 200, boxHeightPx: TALL_BOX_PX };
        expect(layoutRichTextRuns(runs, { ...layout, lines }, box)[0]!.lineOffsetXPx).toBe(startPx);
      }
    );

    it('leaves LEFT at the origin whatever the box width is', () => {
      expect(offsetX(0, 0)).toBe(0);
    });

    it('CENTER keeps centring once the line OVERFLOWS its box (rich_text_label.cpp:1007-1010)', () => {
      // `_draw_line`'s arm is `off.x += Math::floor((width - length) / 2.0)`, with
      // no `length <= l_width` guard: that guard is `TextParagraph::draw`'s
      // (text_paragraph.cpp:1004), which RichTextLabel does not use.
      expect(offsetX(1, 50)).toBe(-21);
      expect(offsetX(1, 91)).toBe(-1);
    });

    it('hangs an OVERFLOWING line off the leading edge under CENTER and RIGHT alike', () => {
      // Neither arm of `_draw_line`'s switch guards on the line fitting.
      expect(offsetX(1, 52)).toBe(-20);
      expect(offsetX(2, 52)).toBe(-40);
    });

    it('still aligns a ZERO-width paragraph, which TextParagraph::draw would have skipped', () => {
      // `if (width > 0)` (text_paragraph.cpp:990) guards the other switch, so
      // CENTER and RIGHT pull the text off the leading edge. `RichTextLabel`
      // clips its contents (`:8225`), so a control this narrow shows none of it.
      expect(offsetX(1, 0)).toBe(-46);
      expect(offsetX(2, 0)).toBe(-92);
    });

    it('positions FILL like LEFT — justification is intra-line, not an origin shift', () => {
      // The LTR FILL arm of `:991`'s switch does nothing at all; only RTL
      // shifts. `fitFilledParagraphs` stretches the line itself.
      expect(offsetX(3, 200)).toBe(0);
    });
  });

  // In the same label, TOP, CENTER and BOTTOM ink rows 6, 69 and 133: `vbegin` 63.5 and 127,
  // and 63.5 + 6 = 69.5 draws on row 69, so the offsets stay floats and each line top floors once.
  describe('layoutRichTextRuns vertical alignment (rich_text_label.cpp:1619-1652)', () => {
    /** The line tops of `text`'s 23px lines in a box `boxHeightPx` tall. */
    function lineTops(text: string, verticalAlignment: number, boxHeightPx: number): number[] {
      const { runs, layout } = singleRun(text, 0);
      return layoutRichTextRuns(runs, layout, { boxWidthPx: 0, boxHeightPx, verticalAlignment }).map(
        (p) => p.lineTopPx
      );
    }

    it('leaves TOP untouched', () => {
      expect(lineTops('A\nB\nC', 0, 300)).toEqual([0, 23, 46]);
    });

    it('halves the slack for CENTER and takes all of it for BOTTOM', () => {
      // 300 - 3 * 23 = 231 of slack.
      expect(lineTops('A\nB\nC', 1, 300)).toEqual([115.5, 138.5, 161.5]);
      expect(lineTops('A\nB\nC', 2, 300)).toEqual([231, 254, 277]);
    });

    it('spreads the slack between the gaps for FILL, without truncating the gap', () => {
      // `float vsep` (`:1628`), not Label's `int`: 115.5 per gap puts the third line at 46 + 231.
      expect(lineTops('A\nB\nC', 3, 300)).toEqual([0, 138.5, 277]);
    });

    // `[font_size][/font_size][p]` leaves an empty text buffer: no height, but a line for `lines` (`:1643-1648`).
    describe('a line of no height', () => {
      const runs = [
        textRun({ text: '\n', fontSizePx: 16, zeroHeightBreak: true }),
        textRun({ text: 'A\nB', fontSizePx: 16 }),
      ];
      const layout = shapeRuns(runs);
      const tops = (verticalAlignment: number) =>
        layoutRichTextRuns(runs, layout, { boxWidthPx: 0, boxHeightPx: 300, verticalAlignment }).map(
          (p) => p.lineTopPx
        );

      it('adds no height to the text', () => {
        expect(tops(0)).toEqual([0, 23]);
      });

      it('counts as a FILL line and takes its gap', () => {
        // 300 - 2 * 23 = 254 of slack over three lines gives 127 a line: A is the second line, B the third.
        expect(tops(3)).toEqual([127, 277]);
      });
    });

    it('needs two lines to have a FILL gap', () => {
      expect(lineTops('A', 3, 300)).toEqual([0]);
    });

    // A 160x40 label with `clip_contents` false and `scroll_active` false draws two of its lines,
    // tops 0 and 23: the third starts at 46, below the box (`pnpm ref:godot`).
    it('draws no line whose top is at or below the bottom of the box (rich_text_label.cpp:973)', () => {
      expect(lineTops('A\nB\nC', 0, 40)).toEqual([0, 23]);
      expect(lineTops('A\nB\nC', 0, 46)).toEqual([0, 23]);
      expect(lineTops('A\nB\nC', 0, 46.5)).toEqual([0, 23, 46]);
    });

    // A 160x40 label with `scroll_following` shows 69 - 40 = 29 rows up: the first line, rows -29
    // to -6, is gone, and the others start at -6 and 17.
    it('shifts every line up by the scroll offset and skips a line that ends above the box (rich_text_label.cpp:978-981)', () => {
      const { runs, layout } = singleRun('A\nB\nC', 0);
      const placements = layoutRichTextRuns(runs, layout, {
        boxWidthPx: 0,
        boxHeightPx: 40,
        scrollOffsetPx: 29,
      });
      expect(placements.map((p) => p.lineTopPx)).toEqual([-6, 17]);
    });

    describe('below the top margin of a normal box', () => {
      const topsBelow = (boxTopPx: number, fields: { boxHeightPx: number; scrollOffsetPx?: number }) => {
        const { runs, layout } = singleRun('A\nB\nC', 0);
        return layoutRichTextRuns(runs, layout, { boxWidthPx: 0, boxTopPx, ...fields }).map(
          (p) => p.lineTopPx
        );
      };

      it('starts the lines at the top of the text rect, fraction included', () => {
        expect(topsBelow(12, { boxHeightPx: 300 })).toEqual([12, 35, 58]);
        expect(topsBelow(4.75, { boxHeightPx: 300 })).toEqual([4.75, 27.75, 50.75]);
      });

      it('draws no line at or below the bottom of the text rect (rich_text_label.cpp:965,973)', () => {
        expect(topsBelow(12, { boxHeightPx: 46 })).toEqual([12, 35]);
      });

      it('draws a line that has scrolled into the top margin (rich_text_label.cpp:978)', () => {
        expect(topsBelow(12, { boxHeightPx: 40, scrollOffsetPx: 23 })).toEqual([-11, 12, 35]);
      });
    });

    it('stays TOP-aligned when the text is TALLER than its box, whatever the alignment', () => {
      // `:1630`'s `text_rect.size.y > total_height` guard. Label has none and
      // pulls its text upward here.
      for (const alignment of [1, 2, 3]) {
        expect(lineTops('A\nB\nC', alignment, 50)).toEqual([0, 23, 46]);
      }
    });
  });
  describe('layoutRichTextRuns visible characters (rich_text_label.cpp:943-947,1466)', () => {
    const AFTER_SHAPING = 1;

    /** The characters drawn per placement, so a hidden glyph is missing from its line. */
    function drawnText(text: string, characters: number, fullText?: { heightPx: number; lineCount: number }) {
      const { runs, layout } = singleRun(text, 0);
      return layoutRichTextRuns(runs, layout, {
        boxWidthPx: 0,
        boxHeightPx: TALL_BOX_PX,
        reveal: { behavior: AFTER_SHAPING, characters, ratio: 0.5, rtl: false },
        fullText,
      }).map((p) => p.layout.lines[0]!.glyphs.map((g) => g.char).join(''));
    }

    it('draws only the glyphs the budget shows', () => {
      expect(drawnText('Hello world', 5)).toEqual(['Hello']);
    });

    it('draws no run of a line whose glyphs are all hidden', () => {
      expect(drawnText('A\nB', 1)).toEqual(['A']);
    });

    it('keeps the line tops of the full text, so a shown last line stays below the hidden ones', () => {
      const runs = [textRun({ text: 'A\nB\nC', fontSizePx: 16 })];
      const layout = shapeRichText(runs, ALL_FACES, {
        fontSizePx: 16,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        ...NO_SEPARATIONS,
      });
      const GLYPHS_RTL = 4;
      // 5 glyphs at 0.34 allow 1, taken from the back: only "C" shows.
      const placements = layoutRichTextRuns(runs, layout, {
        boxWidthPx: 0,
        boxHeightPx: TALL_BOX_PX,
        reveal: { behavior: GLYPHS_RTL, characters: 1, ratio: 0.34, rtl: false },
      });
      expect(placements.map((p) => p.lineTopPx)).toEqual([46]);
    });

    it('aligns a shown prefix inside the box by the height of the whole text', () => {
      // CENTER puts the 69px text of three lines at 115.5 in a 300px box, and one line alone at 138.5.
      const { runs, layout } = singleRun('A', 0);
      const [placement] = layoutRichTextRuns(runs, layout, {
        boxWidthPx: 0,
        boxHeightPx: 300,
        verticalAlignment: 1,
        fullText: { heightPx: 69, lineCount: 3 },
      });
      expect(placement!.lineTopPx).toBe(115.5);
    });
  });
});

describe('shapeRichText — tab stops (rich_text_label.cpp:479-482)', () => {
  /** The pen x of the glyph after a tab in `a<TAB>b`. */
  function xAfterTab(options: { tabStopsPx?: number[]; tabSize?: number }): number {
    const { tabStopsPx = [], tabSize } = options;
    return shapeRuns([textRun({ text: 'a\tb', fontSizePx: 16, tabStopsPx })], { tabSize }).lines[0]!
      .glyphs[2]!.x;
  }

  it('an explicit tab_stops array wins outright, ignoring tab_size', () => {
    expect(xAfterTab({ tabStopsPx: [50, 80], tabSize: 8 })).toBe(50);
  });

  it('falls back to ONE stop derived from tab_size * the space glyph advance when tab_stops is empty', () => {
    // Space advance at size 16 (532 design units of 2048): 4.15625px; tab_size 4 -> 16.625.
    expect(xAfterTab({ tabStopsPx: [], tabSize: 4 })).toBe(16.625);
  });

  it('undefined tab_size falls back to the Godot default of 4', () => {
    expect(xAfterTab({})).toBe(16.625);
  });

  it('tab_size <= 0 disables inline tab alignment entirely (no stops)', () => {
    expect(xAfterTab({ tabSize: 0 })).not.toBe(16.625);
  });

  it('reads the stops of each paragraph from its own first run (`_find_tab_stops`)', () => {
    const runs = [
      textRun({ text: 'a\tb\n', fontSizePx: 16, tabStopsPx: [40] }),
      textRun({ text: 'a\tb', fontSizePx: 16, tabStopsPx: [70] }),
    ];
    const [first, second] = shapeRuns(runs).lines;
    expect([first!.glyphs[2]!.x, second!.glyphs[2]!.x]).toEqual([40, 70]);
  });
});

/**
 * FILL fits each paragraph's lines to the text rect (`text_paragraph.cpp:234-292`). Godot 4.6.3
 * measured "Wave rift over stone" at 16px: with autowrap off, two single-line paragraphs end at
 * x 738 and 739 in a 300px box at x 440, and a `[fill]` paragraph after a plain one fits alone.
 */
describe('RichTextLabel FILL justification', () => {
  const FILL = 3;
  const LEFT = 0;
  const BOX_WIDTH_PX = 300;
  const DEFAULT_FLAGS = 163;

  /** The width of each line, as the first placement of each line carries it. */
  function fittedWidths(
    runs: Parameters<typeof shapeRichText>[0],
    options: { boxWidthPx?: number; autowrapMode?: EnumValue<typeof AutowrapMode>; flags?: number }
  ): number[] {
    const {
      boxWidthPx = BOX_WIDTH_PX,
      autowrapMode = AutowrapMode.AUTOWRAP_OFF,
      flags = DEFAULT_FLAGS,
    } = options;
    const flagged = runs.map((run) => ({ ...run, justificationFlags: flags }));
    const layout = shapeRuns(flagged, { boxWidthPx, autowrapMode });
    const placements = layoutRichTextRuns(flagged, layout, {
      boxWidthPx,
      boxHeightPx: TALL_BOX_PX,
    });
    const widths: number[] = [];
    for (const p of placements) widths[p.lineIndex] = (widths[p.lineIndex] ?? 0) + p.layout.widthPx;
    return widths;
  }

  const fillRun = (text: string, alignment = FILL) => textRun({ text, fontSizePx: FONT_SIZE, alignment });

  it('fits both single-line paragraphs of "Wave rift over stone\\nand amber light" with autowrap off', () => {
    expect(fittedWidths([fillRun('Wave rift over stone\nand amber light')], {})).toEqual([300, 300]);
  });

  it('fits the first line of each paragraph and leaves the last line of each', () => {
    const widths = fittedWidths(
      [
        fillRun(
          'Wave rift over stone and the amber light\nthe tide turns again and again until the sea sleeps'
        ),
      ],
      {
        boxWidthPx: 200,
        autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      }
    );
    expect(widths).toHaveLength(4);
    expect([widths[0], widths[2]]).toEqual([200, 200]);
    expect(widths[1]).toBeLessThan(200);
    expect(widths[3]).toBeLessThan(200);
  });

  it('fits a [fill] paragraph and leaves a plain paragraph before it in a LEFT label', () => {
    const widths = fittedWidths(
      [fillRun('Wave rift over stone\n', LEFT), fillRun('and amber light', FILL)],
      {}
    );
    expect(widths[0]).toBeLessThan(300);
    expect(widths[1]).toBe(300);
  });

  it('fits to the truncated width of a 300.7px box', () => {
    expect(fittedWidths([fillRun('Wave rift over stone')], { boxWidthPx: 300.7 })).toEqual([300]);
  });

  it('fits no line when the flags skip a single line (34)', () => {
    const [width] = fittedWidths([fillRun('Wave rift over stone')], { flags: 34 });
    expect(width).toBeLessThan(300);
  });

  it('fits the last line of a paragraph whose flags do not skip it (`_find_jst_flags`)', () => {
    const WORD_BOUND = 2;
    const widths = fittedWidths([fillRun('Wave rift over stone and the amber light')], {
      boxWidthPx: 200,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      flags: WORD_BOUND,
    });
    expect(widths.at(-1)).toBe(200);
  });

  it('reads the flags of each paragraph from its own first run', () => {
    const WORD_BOUND = 2;
    const runs = [
      { ...fillRun('Wave rift over stone\n'), justificationFlags: WORD_BOUND },
      { ...fillRun('and amber light'), justificationFlags: 34 },
    ];
    const layout = shapeRuns(runs, { boxWidthPx: BOX_WIDTH_PX });
    const widths: number[] = [];
    for (const p of layoutRichTextRuns(runs, layout, {
      boxWidthPx: BOX_WIDTH_PX,
      boxHeightPx: TALL_BOX_PX,
    })) {
      widths[p.lineIndex] = (widths[p.lineIndex] ?? 0) + p.layout.widthPx;
    }
    expect(widths[0]).toBe(300);
    expect(widths[1]).toBeLessThan(300);
  });
});

describe('layoutRichTextRuns run attribution', () => {
  it('gives the paragraph terminator to the run that holds its "\\n", and the next line to the next run', () => {
    const runs = [
      textRun({ text: 'a\n', fontSizePx: FONT_SIZE }),
      textRun({ text: 'b', fontSizePx: FONT_SIZE, bold: true }),
    ];
    const placements = layoutRichTextRuns(runs, shapeRuns(runs), { boxWidthPx: 0, boxHeightPx: TALL_BOX_PX });
    expect(placements.map((p) => [p.lineIndex, p.layout.lines[0]!.text])).toEqual([
      [0, 'a​'],
      [1, 'b'],
    ]);
  });
});

describe('RichTextLabel paragraph direction', () => {
  const AUTO = 0;
  const RTL = 2;
  const INHERITED = 3;

  function runsOf(props: Partial<RichTextLabelProperties>, overrides: Partial<SolveNode> = {}) {
    const all = { ...controlProps({ name: 'RTL', ...PARSED_DEFAULTS, bbcodeEnabled: true }), ...props };
    return styledTextRuns(node(all, overrides), all, WHITE, FONT_SIZE);
  }

  function visualLines(runs: Parameters<typeof shapeRichText>[0]): string[] {
    return shapeRuns(runs).lines.map((line) => visualChars(line));
  }

  it('shapes a [p dir=rtl] paragraph with its "!" first, and the plain paragraph after it as written', () => {
    expect(visualLines(runsOf({ text: '[p dir=rtl]ab![/p]\nab!' }))).toEqual(['\u200b!ab', 'ab!']);
  });

  // rich_text_label.cpp:599,666,756
  it('reads the direction, not the language, from the first item of the line', () => {
    expect(visualLines(runsOf({ text: '[b][p dir=rtl]ab!\nab![/p][/b]' }))).toEqual(['ab!\u200b', '!ab']);
    expect(runsOf({ text: '[b][p dir=rtl lang=he]a[/p][/b]' })[0]!.bidi).toMatchObject({
      direction: AUTO,
      language: 'he',
    });
  });

  // rich_text_label.cpp:476,587
  it('reads the tab stops and the justification from the first item of the line', () => {
    const [first, later] = runsOf({ text: '[b][p tab_stops=90 jst=w]a\nb[/p][/b]' });
    expect(first).toMatchObject({ tabStopsPx: [], justificationFlags: PARSED_DEFAULTS.justificationFlags });
    expect(later).toMatchObject({ tabStopsPx: [90], justificationFlags: 2 });
  });

  it('shapes the whole text in text_direction without BBCode', () => {
    expect(visualLines(runsOf({ text: 'ab!', bbcodeEnabled: false, textDirection: RTL }))).toEqual(['!ab']);
  });

  it('shapes INHERITED in the layout direction', () => {
    expect(visualLines(runsOf({ text: 'ab!', textDirection: INHERITED }, { rtl: true }))).toEqual(['!ab']);
  });

  it('takes the language of neutral text from [p lang]', () => {
    expect(visualLines(runsOf({ text: '[p lang=he]12![/p]' }))).toEqual(['!12']);
  });

  // `_draw_line` (`rich_text_label.cpp:987-1014`) reads the direction the paragraph sets, not the one it infers.
  describe('layoutRichTextRuns line offset', () => {
    // "Threat level" at 16px shapes to a ceiled line width of 92 (`textLayout.test.ts`).
    function offsetX(alignment: number, direction: number, text = 'Threat level'): number {
      const runs = [textRun({ text, fontSizePx: FONT_SIZE, alignment, bidi: { direction } })];
      return layoutRichTextRuns(runs, shapeRuns(runs), { boxWidthPx: 200, boxHeightPx: TALL_BOX_PX })[0]!
        .lineOffsetXPx;
    }

    it('starts an RTL LEFT line at the right edge', () => {
      expect(offsetX(0, RTL)).toBe(108);
    });

    // `_shape_line` fits the line to the box (`text_paragraph.cpp:250-253`), so it fills the box from 0.
    it('fits an RTL FILL line to the box, which starts it at the left edge', () => {
      expect(offsetX(3, RTL)).toBe(0);
    });

    // A line with no space has nothing to fit, so FILL keeps the origin LEFT takes.
    it('starts an RTL FILL line where an RTL LEFT line starts', () => {
      expect(offsetX(3, RTL, 'Threat')).toBe(offsetX(0, RTL, 'Threat'));
      expect(offsetX(3, RTL, 'Threat')).toBeGreaterThan(0);
    });

    it('leaves an RTL RIGHT line at the left edge', () => {
      expect(offsetX(2, RTL)).toBe(0);
    });

    it('centres an RTL CENTER line', () => {
      expect(offsetX(1, RTL)).toBe(54);
    });

    it('keeps an AUTO paragraph at the left, though it infers RTL', () => {
      expect(offsetX(0, AUTO, 'שלום')).toBe(0);
    });
  });

  it('aligns a wrapped line by its paragraph, not by the run it starts with', () => {
    // `_find_alignment(l.from)` (`rich_text_label.cpp:598`): one alignment for every line of a paragraph.
    const runs = [
      textRun({ text: 'Threat level ', fontSizePx: FONT_SIZE, alignment: 1 }),
      textRun({ text: 'Threat level', fontSizePx: FONT_SIZE, alignment: 0 }),
    ];
    const layout = shapeRuns(runs, { boxWidthPx: 100, autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART });
    const placements = layoutRichTextRuns(runs, layout, { boxWidthPx: 100, boxHeightPx: TALL_BOX_PX });
    expect(placements.map((p) => [p.lineIndex, p.lineOffsetXPx])).toEqual([
      [0, 4],
      [1, 4],
    ]);
  });
});

// `_shape_substr` takes each line's ascent and descent over the fonts of its glyphs (`text_server_adv.cpp:5486-5487`).
describe('richTextContentHeightPx — a glyph from a fallback face', () => {
  it("grows the line to the fallback face's ascent and descent", () => {
    const tall: FontMetrics = {
      ...OPEN_SANS_FONT_METRICS,
      ascent: 4096,
      descent: 1024,
      hasGlyph: () => true,
    };
    const face: FontMetrics = {
      ...OPEN_SANS_FONT_METRICS,
      hasGlyph: (ch) => ch !== '一',
      fallbacks: [tall],
    };
    const run = textRun({ text: 'A一', fontSizePx: 16 });
    const layout = shapeText(run.text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      lineSpacingPx: 0,
      fontMetrics: face,
    });
    // ceil(4096 * 16 / 2048) + ceil(1024 * 16 / 2048) = 32 + 8.
    expect(richTextContentHeightPx([run], { ...layout, paragraphSeparationPx: 0 })).toBe(40);
  });
});

describe('layoutRichTextRuns line tops — each paragraph starts below its ceiled lines (rich_text_label.cpp:1894, :2656)', () => {
  /** A face of ascent 18 px and descent 6 px at 24 px, which lacks `一`, so its line holds a 30 px hex-code box. */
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

  function lineTopsOf(text: string, boxWidthPx: number): number[] {
    const run = textRun({ text, fontSizePx: 24 });
    const layout = shapeText(text, {
      fontSizePx: 24,
      boxWidthPx,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      lineSpacingPx: 0,
      fontMetrics: SHORT_FACE,
      paragraphSeparator: '\n',
      terminateLastParagraph: false,
    });
    const placements = layoutRichTextRuns(
      [run],
      { ...layout, paragraphSeparationPx: 0 },
      { boxWidthPx, boxHeightPx: TALL_BOX_PX }
    );
    return placements.map((placement) => placement.lineTopPx);
  }

  // The box raises the line to 0.85 * 30 = 25.5 px above and the face's 6 px below: 31.5 px.
  it('starts the next paragraph 32 px down, the ceiled line', () => {
    expect(lineTopsOf('A一\nA一', TALL_BOX_PX)).toEqual([0, 32]);
  });

  it('steps the wrapped lines of one paragraph by the bare 31.5 px', () => {
    expect(lineTopsOf('A一 A一', 40)).toEqual([0, 31.5]);
  });
});

/** `Line::get_height` (rich_text_label.h:195-197) */
describe('line_separation and paragraph_separation', () => {
  const OPEN = { lineSpacingPx: 8, paragraphSeparationPx: 12 };
  const TIGHT = { lineSpacingPx: -6, paragraphSeparationPx: 20 };
  /** Narrower than two letters, so each letter is a line of its own. */
  const ONE_LETTER_PX = 12;

  function shapedLetters(text: string, separations: ReturnType<typeof richTextSeparations>) {
    const runs = [textRun({ text, fontSizePx: FONT_SIZE })];
    const autowrapMode = AutowrapMode.AUTOWRAP_WORD;
    return { runs, layout: shapeRuns(runs, { boxWidthPx: ONE_LETTER_PX, autowrapMode, separations }) };
  }

  function lineTops(
    text: string,
    separations: ReturnType<typeof richTextSeparations>,
    box: { boxHeightPx?: number; verticalAlignment?: number; scrollOffsetPx?: number } = {}
  ): number[] {
    const { runs, layout } = shapedLetters(text, separations);
    const alignment = { boxWidthPx: ONE_LETTER_PX, boxHeightPx: TALL_BOX_PX, ...box };
    return layoutRichTextRuns(runs, layout, alignment).map((p) => p.lineTopPx);
  }

  it('reads both theme constants of the label', () => {
    const label = node({}, { constants: { line_separation: 8, paragraph_separation: 12 } });
    expect(richTextSeparations(label)).toEqual(OPEN);
  });

  it('takes the constants of the default theme for a label that sets none', () => {
    expect(richTextSeparations(node({}))).toEqual(NO_SEPARATIONS);
  });

  it('throws for a node whose theme items lack a separation', () => {
    expect(() => richTextSeparations({ constants: { line_separation: 8 } })).toThrow(
      /"paragraph_separation"/
    );
  });

  it('steps a line by line_separation and a paragraph by both (rich_text_label.cpp:970,2656)', () => {
    expect(lineTops('A A\nB\nC', OPEN)).toEqual([0, 31, 74, 117]);
    expect(lineTops('A A\nB\nC', TIGHT)).toEqual([0, 17, 54, 91]);
  });

  it('counts the last separations in the content height (rich_text_label.cpp:7502)', () => {
    const { runs, layout } = shapedLetters('A A\nB\nC', OPEN);
    expect(richTextContentHeightPx(runs, layout)).toBe(117 + 23 + 8 + 12);
  });

  it('leaves the last separations out of the content height for a negative line_separation (rich_text_label.cpp:7500)', () => {
    const { runs, layout } = shapedLetters('A A\nB\nC', TIGHT);
    expect(richTextContentHeightPx(runs, layout)).toBe(91 + 23);
  });

  it('counts the last separations in the scroll height (rich_text_label.cpp:555)', () => {
    const { runs, layout } = shapedLetters('A A\nB\nC', OPEN);
    expect(richTextScrollHeightPx(runs, layout)).toBe(117 + 23 + 8 + 12);
  });

  it('counts the last separations in the scroll height for a negative line_separation too', () => {
    const { runs, layout } = shapedLetters('A A\nB\nC', TIGHT);
    expect(richTextScrollHeightPx(runs, layout)).toBe(91 + 23 - 6 + 20);
  });

  it('holds only the separations of one line in the scroll height of an empty text (text_server.cpp:1203-1205)', () => {
    expect(richTextScrollHeightPx([], shapeRuns([], { separations: OPEN }))).toBe(8 + 12);
  });

  it('grows a fit_content label by its theme constants', () => {
    const height = (constants: Record<string, number>) => {
      const label = node({ text: 'A\nB\nC', fitContent: true, autowrapMode: 0 }, { constants });
      return richTextLabelMinimumSize(label, ctx()).y;
    };
    expect(height({})).toBe(3 * 23);
    expect(height({ line_separation: 8, paragraph_separation: 12 })).toBe(3 * 43);
  });

  // `pnpm ref:godot` draws a PanelContainer around each empty label 20 px and 0 px tall.
  it.each([
    [8, 12, 20],
    [-4, 12, 0],
  ])('gives an empty fit_content label at %i and %i a height of %i', (line, paragraph, height) => {
    const constants = { line_separation: line, paragraph_separation: paragraph };
    const label = node({ text: '', fitContent: true }, { constants });
    expect(richTextLabelMinimumSize(label, ctx())).toEqual({ x: 1, y: height });
  });

  it('aligns by the content height (rich_text_label.cpp:2606-2637)', () => {
    // Slack: 300 - 129 = 171 for OPEN, and 300 - 97 = 203 for TIGHT.
    const at = (verticalAlignment: number) => ({ boxHeightPx: 300, verticalAlignment });
    expect(lineTops('A\nB\nC', OPEN, at(1))).toEqual([85.5, 128.5, 171.5]);
    expect(lineTops('A\nB\nC', OPEN, at(2))).toEqual([171, 214, 257]);
    expect(lineTops('A\nB\nC', OPEN, at(3))).toEqual([0, 128.5, 257]);
    expect(lineTops('A\nB\nC', TIGHT, at(2))).toEqual([203, 240, 277]);
  });

  it('draws no paragraph whose next one starts above the scroll offset, though its last line reaches past it (rich_text_label.cpp:2007-2019)', () => {
    // Steps of 11: the second paragraph starts at 11, above the offset, and the first line ends at 23.
    const overlapping = { lineSpacingPx: -12, paragraphSeparationPx: 0 };
    const box = { boxHeightPx: 32, scrollOffsetPx: 12 };
    expect(lineTops('A\nB\nC\nD', overlapping, box)).toEqual([-1, 10, 21]);
  });

  it('keeps the last paragraph, however far the offset (rich_text_label.cpp:2019)', () => {
    const overlapping = { lineSpacingPx: -12, paragraphSeparationPx: 0 };
    expect(lineTops('A\nB', overlapping, { boxHeightPx: 32, scrollOffsetPx: 23 })).toEqual([-12]);
  });

  it('stops at the first line below the box, though a later one steps back up into it (rich_text_label.cpp:973-975)', () => {
    // The second paragraph starts at 43 and its lines step up by 7: 43, 36.
    const rising = { lineSpacingPx: -30, paragraphSeparationPx: 50 };
    expect(lineTops('A\nB B', rising, { boxHeightPx: 40 })).toEqual([0]);
    expect(lineTops('A\nB B', rising, { boxHeightPx: 44 })).toEqual([0, 43, 36]);
  });

  it('drops the lines of a paragraph after one below the box, and draws the paragraph after it (rich_text_label.cpp:973-975)', () => {
    const rising = { lineSpacingPx: -30, paragraphSeparationPx: 0 };
    const tall = textRun({ text: 'A ', fontSizePx: 48 });
    const runs = [tall, textRun({ text: 'B B\nC', fontSizePx: FONT_SIZE })];
    const layout = shapeRuns(runs, {
      boxWidthPx: ONE_LETTER_PX,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD,
      separations: rising,
    });
    const topsIn = (boxHeightPx: number) =>
      layoutRichTextRuns(runs, layout, { boxWidthPx: ONE_LETTER_PX, boxHeightPx }).map((p) => p.lineTopPx);
    // The tall first line puts the second one low. Each line after it steps up by 30 - 23.
    const secondTopPx = layout.lines[0]!.ascentPx + layout.lines[0]!.descentPx - 30;
    expect(topsIn(TALL_BOX_PX)).toEqual([0, secondTopPx, secondTopPx - 7, secondTopPx - 14]);
    expect(topsIn(secondTopPx)).toEqual([0, secondTopPx - 14]);
  });
});

describe('styledTextRuns: [font_size], [outline_size] and [outline_color]', () => {
  const NORMAL = 18;
  const FALLBACK = 16;
  const BLACK = { r: 0, g: 0, b: 0, a: 1 };
  const RED = { r: 1, g: 0, b: 0, a: 1 };

  function runsOf(
    text: string,
    props: Partial<RichTextLabelProperties> = {},
    overrides?: Partial<SolveNode>
  ) {
    return styledTextRuns(
      node({}, overrides),
      parsedProps({ text, bbcodeEnabled: true, ...props }),
      WHITE,
      NORMAL
    );
  }

  describe('[font_size] (rich_text_label.cpp:6161-6165, :639-641)', () => {
    it('sizes its text, and the text around it keeps the control size', () => {
      const runs = runsOf('a[font_size=30]b[/font_size]c');
      expect(runs.map((run) => run.fontSizePx)).toEqual([NORMAL, 30, NORMAL]);
    });

    it('beats the size of a [b] it sits in, as `_shape_line` reads the size item after the font item', () => {
      const [run] = runsOf('[b][font_size=30]x[/font_size][/b]');
      expect(run!.bold).toBe(true);
      expect(run!.fontSizePx).toBe(30);
    });

    it('takes the innermost size', () => {
      const [run] = runsOf('[font_size=30][font_size=40]x[/font_size][/font_size]');
      expect(run!.fontSizePx).toBe(40);
    });

    it.each(['0', '-5', 'wide'])(
      'keeps the control size for the value %s, as `font_size > 0` gates it',
      (value) => {
        const [run] = runsOf(`[font_size=${value}]x[/font_size]`);
        expect(run!.fontSizePx).toBe(NORMAL);
      }
    );

    it('keeps the style size of a [b] for a value of 0', () => {
      const [run] = runsOf('[b][font_size=0]x[/font_size][/b]');
      expect(run!.fontSizePx).toBe(FALLBACK);
    });
  });

  describe('[outline_size] and [outline_color] (rich_text_label.cpp:3326-3338, :3575-3588, :6154-6159, :6367-6371)', () => {
    it('draws no outline by default: the theme outline_size is 0 and the colour is black', () => {
      const [run] = runsOf('x');
      expect(run!.outline.sizePx).toBe(0);
      expect(run!.outline.color).toEqual(BLACK);
    });

    it('sets the size inside the tag only', () => {
      const runs = runsOf('a[outline_size=3]b[/outline_size]c');
      expect(runs.map((run) => run.outline.sizePx)).toEqual([0, 3, 0]);
    });

    it('clamps a negative size to 0 (`push_outline_size(MAX(0, fnt_size))`)', () => {
      const [run] = runsOf('[outline_size=-4]x[/outline_size]', {}, { constants: { outline_size: 2 } });
      expect(run!.outline.sizePx).toBe(0);
    });

    it('starts from the theme outline_size and font_outline_color', () => {
      const [run] = runsOf('x', {}, { constants: { outline_size: 2 }, colors: { font_outline_color: RED } });
      expect(run!.outline.sizePx).toBe(2);
      expect(run!.outline.color).toEqual(RED);
    });

    it('sets the colour inside the tag, innermost first', () => {
      const runs = runsOf('[outline_color=red]a[outline_color=#00ff00]b[/outline_color]c[/outline_color]d');
      expect(runs.map((run) => run.outline.color)).toEqual([RED, { r: 0, g: 1, b: 0, a: 1 }, RED, BLACK]);
    });

    it('falls back to the control default colour for a value that is not a colour (`Color::from_string(value, default_color)`)', () => {
      const [run] = runsOf('[outline_color=nonsense]x[/outline_color]');
      expect(run!.outline.color).toEqual(WHITE);
    });
  });
});

describe('richTextLabelMinimumSize: [font_size]', () => {
  it('grows the line to the pitch at the tag size', () => {
    const height = (text: string) =>
      richTextLabelMinimumSize(node({ fitContent: true, autowrapMode: 0, bbcodeEnabled: true, text }), ctx())
        .y;
    // ceil(2189*32/2048) + ceil(600*32/2048) = 35 + 10 against 23 at 16 px.
    expect(height('A')).toBe(OWN_LINE_PITCH);
    expect(height('[font_size=32]A[/font_size]')).toBe(45);
  });
});

// `rich_text_label.cpp:196-373,1017-1039,3407-3460`. OpenSans_SemiBold at 16 px, worked by hand from
// the hmtx advances: ' ' 532/2048 = 4.156, '•' 770 = 6.016, '1' 1171 = 9.148, '.' 561 = 4.383. A marker is
// as wide as its ceiled pen advance, and a margin is `int(tab_size * 4.156)` = 16.
describe('RichTextLabel lists and indents', () => {
  const BOX_WIDTH_PX = 160;
  const MARGIN_PX = 16;
  const BULLET_MARKER_PX = 11;

  function listPlacements(
    text: string,
    props: Partial<RichTextLabelProperties> = {},
    reveal?: RichTextReveal,
    fontOverrides?: SolveNode['fontOverrides']
  ) {
    const label = { text, bbcodeEnabled: true, ...props } as RichTextLabelProperties;
    const labelNode = node(label, fontOverrides && { fontOverrides });
    const runs = styledTextRuns(labelNode, label, WHITE, FONT_SIZE, BOX_WIDTH_PX);
    const layout = shapeRichText(runs, resolveRichTextFaces(labelNode, richTextStylesInUse(runs)), {
      fontSizePx: FONT_SIZE,
      boxWidthPx: BOX_WIDTH_PX,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      tabSize: props.tabSize,
      localizeNumeralSystem: props.localizeNumeralSystem,
      ...NO_SEPARATIONS,
    });
    return layoutRichTextRuns(runs, layout, { boxWidthPx: BOX_WIDTH_PX, boxHeightPx: TALL_BOX_PX, reveal });
  }

  /** The text of each placement with its left offset, the marker as `<marker>`. */
  function textAndOffset(placements: ReturnType<typeof listPlacements>) {
    return placements.map((p) => [p.layout.lines[0]!.text.replace('​', ''), p.lineOffsetXPx]);
  }

  describe('the marker takes the size and outline of its item (`:342-358`, `:1020-1021`)', () => {
    const markerOf = (text: string) => listPlacements(text)[0]!;

    it('takes the outermost [font_size] around the item', () => {
      const marker = markerOf('[ul][font_size=30]a[/font_size][/ul]');
      expect(marker.fontSizePx).toBe(30);
      expect(markerOf('[font_size=24][ul][font_size=30]a[/font_size][/ul][/font_size]').fontSizePx).toBe(24);
    });

    it('widens the inset to the marker at that size', () => {
      const plainOffset = listPlacements('[ul]a[/ul]')[1]!.lineOffsetXPx;
      const sizedOffset = listPlacements('[ul][font_size=32]a[/font_size][/ul]')[1]!.lineOffsetXPx;
      expect(sizedOffset).toBeGreaterThan(plainOffset);
    });

    it('takes the outline size and colour of its item, the outermost first', () => {
      const marker = markerOf('[ul][outline_size=3][outline_color=red]a[/outline_color][/outline_size][/ul]');
      expect(marker.outline).toEqual({ sizePx: 3, color: { r: 1, g: 0, b: 0, a: 1 } });
    });

    it.each(['0', '-7'])(
      'draws no marker at a [font_size] of %s, and adds no width (`item_font_size != -1`)',
      (value) => {
        const placements = listPlacements(`[ul][font_size=${value}]a[/font_size][/ul]`);
        expect(textAndOffset(placements).slice(0, 2)).toEqual([
          ['', MARGIN_PX],
          ['a', MARGIN_PX],
        ]);
      }
    );

    it('keeps the font size for a [font_size] of -1, which `item_font_size` uses for none', () => {
      expect(markerOf('[ul][font_size=-1]a[/font_size][/ul]').fontSizePx).toBe(FONT_SIZE);
    });

    it('has no outline where its item has none, and the colour falls to the base colour', () => {
      expect(markerOf('[ul]a[/ul]').outline).toEqual({ sizePx: 0, color: WHITE });
    });

    it('takes the formatting opened at the start of an empty item', () => {
      const [marker] = listPlacements(
        '[ul][font_size=30][outline_size=2]\nb[/outline_size][/font_size][/ul]'
      );
      expect([marker!.fontSizePx, marker!.outline.sizePx]).toEqual([30, 2]);
    });
  });

  it('insets an [indent] line by tab_size spaces and draws no marker', () => {
    expect(textAndOffset(listPlacements('[indent]a[/indent]'))).toEqual([['a', MARGIN_PX]]);
  });

  it('adds the margin of each nested [indent], summed before it truncates (`_find_margin` returns an int)', () => {
    // The outer [indent] holds a line of no height, which draws nothing.
    expect(textAndOffset(listPlacements('[indent][indent]a[/indent][/indent]'))).toEqual([['a', 33]]);
  });

  it('follows tab_size, and keeps one pixel for none', () => {
    expect(textAndOffset(listPlacements('[indent]a[/indent]', { tabSize: 2 }))).toEqual([['a', 8]]);
    expect(textAndOffset(listPlacements('[indent]a[/indent]', { tabSize: 0 }))).toEqual([['a', 1]]);
  });

  it.each(['[indent]a[/indent]', '[indent][b]a[/b][/indent]', '[ol type=1]a[/ol]'])(
    'widens the margin of %s by the space spacing of the font around it',
    (text) => {
      const spaced: FontResource = {
        kind: 'variation',
        baseFont: null,
        fallbacks: [],
        properties: { spacing_space: '5' },
      };
      const insetOf = (font?: FontResource) =>
        listPlacements(text, {}, undefined, font && { normal_font: font })[0]!.lineOffsetXPx;
      expect(insetOf(spaced) - insetOf()).toBe(4 * 5);
    }
  );

  it('draws the bullet right-aligned in the inset, and the text after it', () => {
    expect(textAndOffset(listPlacements('[ul]a[/ul]'))).toEqual([
      ['• ', MARGIN_PX],
      ['a', MARGIN_PX + BULLET_MARKER_PX],
    ]);
  });

  it('draws the [ul bullet=...] option as the bullet', () => {
    expect(textAndOffset(listPlacements('[ul bullet=*]a[/ul]'))[0]![0]).toBe('* ');
  });

  // A list marker is a `TextLine`, which never breaks (rich_text_label.h:163).
  it('keeps a bullet with a line break on one line', () => {
    const [marker] = listPlacements('[ul bullet=a\nb]x[/ul]');
    expect(marker!.layout.lines.map((line) => line.text)).toEqual(['a\nb ']);
  });

  it('draws a marker for an empty item, which keeps its line', () => {
    const placements = listPlacements('[ul]a\n\nb[/ul]');
    expect(placements.filter((p) => p.layout.lines[0]!.text === '• ')).toHaveLength(3);
  });

  // `_draw_line` skips the prefix of a line whose `char_offset` is past the budget, or whose first glyph
  // the glyph budget hides (`rich_text_label.cpp:1016`). The second item starts at character 2.
  describe('with visible_characters', () => {
    const markersShown = (reveal: RichTextReveal) =>
      listPlacements('[ul]a\nb[/ul]', {}, reveal).filter((p) => p.layout.lines[0]!.text === '• ').length;

    it('draws the marker of an item that starts at or before the budget, and not one past it', () => {
      const afterShaping = (characters: number) => ({
        behavior: VisibleCharactersBehavior.VC_CHARS_AFTER_SHAPING,
        characters,
        ratio: 0.5,
        rtl: false,
      });
      expect([markersShown(afterShaping(1)), markersShown(afterShaping(2))]).toEqual([1, 2]);
    });

    it('draws no marker when the glyph budget hides the first glyph of its item', () => {
      expect(
        markersShown({
          behavior: VisibleCharactersBehavior.VC_GLYPHS_LTR,
          characters: 0,
          ratio: 0,
          rtl: false,
        })
      ).toBe(0);
    });
  });

  it('wraps an item at the box width less its inset', () => {
    const placements = listPlacements('[ul]aaaaaaaa bbbbbbbb cccccccc dddddddd[/ul]');
    const lines = placements.filter((p) => p.layout.lines[0]!.text !== '• ');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.lineOffsetXPx + line.layout.widthPx).toBeLessThanOrEqual(BOX_WIDTH_PX);
    }
    expect(new Set(lines.map((p) => p.lineOffsetXPx))).toEqual(new Set([MARGIN_PX + BULLET_MARKER_PX]));
  });

  it('draws the marker on the first line of a wrapped item only', () => {
    const placements = listPlacements('[ul]aaaaaaaa bbbbbbbb cccccccc dddddddd[/ul]');
    expect(placements.filter((p) => p.layout.lines[0]!.text === '• ')).toHaveLength(1);
  });

  it.each([
    ['[ol]a\nb\nc\nd[/ol]', ['1. ', '2. ', '3. ', '4. ']],
    ['[ol type=1]a\nb[/ol]', ['1. ', '2. ']],
    ['[ol type=a]a\nb\nc[/ol]', ['a. ', 'b. ', 'c. ']],
    ['[ol type=A]a\nb[/ol]', ['A. ', 'B. ']],
    ['[ol type=i]a\nb\nc\nd[/ol]', ['i. ', 'ii. ', 'iii. ', 'iv. ']],
    ['[ol type=I]a\nb\nc\nd[/ol]', ['I. ', 'II. ', 'III. ', 'IV. ']],
  ])('numbers %j as %j', (source, markers) => {
    const drawn = listPlacements(source)
      .map((p) => p.layout.lines[0]!.text)
      .filter((text) => text.endsWith('. '));
    expect(drawn).toEqual(markers);
  });

  describe('with localize_numeral_system', () => {
    const markersOf = (source: string, props: Partial<RichTextLabelProperties>) =>
      listPlacements(source, props)
        .map((p) => p.layout.lines[0]!.text)
        .filter((text) => text.endsWith('. ') || text.endsWith('.'));

    it('writes the numbers of an [ol] in the digits of the label language (`_get_prefix`, `:255-258`)', () => {
      const props = { localizeNumeralSystem: true, language: 'ar' };
      expect(markersOf('[ol]a\nb\nc[/ol]', props)).toEqual(['١. ', '٢. ', '٣. ']);
    });

    it('writes the digits of a [lang] tag over the label language', () => {
      const props = { localizeNumeralSystem: true, language: 'ar' };
      expect(markersOf('[lang=fa][ol]a\nb[/ol][/lang]', props)).toEqual(['۱. ', '۲. ']);
    });

    // rich_text_label.cpp:257,364
    it('writes the digits of a [lang] tag inside the list only where the tag opens the line', () => {
      const props = { localizeNumeralSystem: true, language: 'en' };
      expect(markersOf('[ol][lang=ar]a[/lang]\nb[/ol]', props)).toEqual(['1. ', '2. ']);
      expect(markersOf('[ol]a\n[lang=ar]b[/lang][/ol]', props)).toEqual(['1. ', '٢. ']);
    });

    it('writes every digit of a number past nine', () => {
      const props = { localizeNumeralSystem: true, language: 'fa' };
      expect(markersOf('[ol]a\nb\nc\nd\ne\nf\ng\nh\ni\nj[/ol]', props).at(-1)).toBe('۱۰. ');
    });

    it('writes each number of a nested [ol] in the digits', () => {
      const props = { localizeNumeralSystem: true, language: 'ar' };
      expect(markersOf('[ol]a\n[ol]b[/ol][/ol]', props)).toEqual(['١. ', '١.١. ']);
    });

    it('leaves a letter or roman numeral as it is', () => {
      const props = { localizeNumeralSystem: true, language: 'ar' };
      expect(markersOf('[ol type=a]a\nb[/ol]', props)).toEqual(['a. ', 'b. ']);
      expect(markersOf('[ol type=I]a\nb[/ol]', props)).toEqual(['I. ', 'II. ']);
    });

    it('writes the digits of the language by default, as `localize_numeral_system` is on (`control.h:293`)', () => {
      expect(markersOf('[ol]a\nb[/ol]', { language: 'ar' })).toEqual(['١. ', '٢. ']);
    });

    it('writes ASCII digits when the property is off', () => {
      expect(markersOf('[ol]a\nb[/ol]', { localizeNumeralSystem: false, language: 'ar' })).toEqual([
        '1. ',
        '2. ',
      ]);
    });

    it('writes ASCII digits for a language with no number system', () => {
      expect(markersOf('[ol]a\nb[/ol]', { localizeNumeralSystem: true, language: 'en' })).toEqual([
        '1. ',
        '2. ',
      ]);
    });
  });

  it('writes the marker of a nested list as the outer number, a dot and the inner number', () => {
    const drawn = listPlacements('[ol]a\n[ol type=a]b\nc[/ol]\nd[/ol]')
      .map((p) => p.layout.lines[0]!.text)
      .filter((text) => text.endsWith('. '));
    expect(drawn).toEqual(['1. ', '1.a. ', '1.b. ', '2. ']);
  });

  it('draws a bullet in a list nested in a numbered one, and stops the number at a bullet', () => {
    const drawn = listPlacements('[ol]a\n[ul]b[/ul][/ol]')
      .map((p) => p.layout.lines[0]!.text)
      .filter((text) => text.endsWith(' ') && !text.includes('​'));
    expect(drawn).toEqual(['1. ', '• ']);
  });

  it('sizes every marker of a list to its widest', () => {
    const [a, b] = listPlacements('[ol type=i]a\nb\nc\nd[/ol]').filter((p) =>
      p.layout.lines[0]!.text.endsWith('. ')
    );
    // 'i. ' is narrower than 'ii. ', yet each ends at the text, whose ceiled width is its own.
    const rightEdge = (marker: typeof a) =>
      marker!.lineOffsetXPx + Math.ceil(marker!.layout.lines[0]!.widthPx);
    expect(rightEdge(a)).toBe(rightEdge(b));
  });

  it('draws the marker in the bold face of a bold item', () => {
    const plain = listPlacements('[ul]a[/ul]')[0]!;
    const bold = listPlacements('[ul][b]a[/b][/ul]')[0]!;
    expect(bold.layout.lines[0]!.text).toBe('• ');
    expect(bold.layout.fontMetrics).not.toBe(plain.layout.fontMetrics);
  });

  it('colours the marker with the outermost colour of its item (`:342-349`)', () => {
    const [marker] = listPlacements('[ul][color=red][color=blue]a[/color][/color][/ul]');
    expect(marker!.color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  it('colours the marker of an empty item with the colour opened and closed at its start (`:312-321`)', () => {
    const drawn = listPlacements('[ul]a\n[color=blue][/color]\n[/ul]').filter(
      (p) => p.layout.lines[0]!.text === '• '
    );
    expect(drawn.map((p) => p.color)).toEqual([WHITE, { r: 0, g: 0, b: 1, a: 1 }]);
  });

  it('draws no marker and no inset on the first line when a styling tag opens it (`:4096-4103`)', () => {
    const drawn = textAndOffset(listPlacements('[color=red][ul]a\nb[/ul][/color]'));
    expect(drawn).toEqual([
      ['a', 0],
      ['b', MARGIN_PX],
    ]);
  });

  it('draws the marker at the line end under right-to-left, and the text after the inset', () => {
    const placements = listPlacements('[ul]a[/ul]', { textDirection: 2 });
    const [marker, text] = placements;
    const textWidthPx = Math.ceil(
      text!.layout.lines[0]!.glyphs.reduce((sum, glyph) => sum + glyph.advance, 0)
    );
    expect(text!.lineOffsetXPx).toBe(BOX_WIDTH_PX - MARGIN_PX - BULLET_MARKER_PX - textWidthPx);
    expect(marker!.lineOffsetXPx).toBe(text!.lineOffsetXPx + textWidthPx);
  });

  it('sums each pen from the line offset across its style runs (`rich_text_label.cpp:1155,1508`)', () => {
    const [first, second] = listPlacements('[center]ab[color=red]cd[/color][/center]');
    const [a, b] = first!.layout.lines[0]!.glyphs;
    expect(a!.x).toBe(Math.fround(first!.lineOffsetXPx));
    expect(second!.layout.lines[0]!.glyphs[0]!.x).toBe(
      Math.fround(Math.fround(a!.x + Math.fround(a!.advance)) + Math.fround(b!.advance))
    );
  });
});

describe('richTextLabelMinimumSize height of a final line break', () => {
  const heightOf = (text: string) =>
    richTextLabelMinimumSize(node({ text, bbcodeEnabled: true, fitContent: true, autowrapMode: 0 }), ctx()).y;

  // `get_content_height` measured in Godot 4.6.3: the line after a final `\n` holds no item, so it has no height.
  it('gives `a\n` the height of one line', () => {
    expect(heightOf('a\n')).toBe(heightOf('a'));
  });

  it('keeps the height of a blank line between two others', () => {
    expect(heightOf('a\n\nb')).toBe(3 * heightOf('a'));
  });

  it('gives a list of two items the height of two lines, as each item ends in a `\n`', () => {
    expect(heightOf('[ul]a\nb[/ul]')).toBe(2 * heightOf('a'));
  });

  it('gives the empty first line of a list that a paragraph tag follows no height', () => {
    expect(heightOf('[ul][center]one\ntwo[/center][/ul]')).toBe(2 * heightOf('a'));
  });
});

describe('richTextLabelMinimumSize with a list', () => {
  it('counts the inset and the widest marker in the content width (`:7513-7518`)', () => {
    const props = { text: '[ul]a[/ul]', bbcodeEnabled: true, fitContent: true, autowrapMode: 0 };
    // 16 margin + 11 marker + 'a' ceiled to 10, as `get_content_width` truncates the sum into an int.
    expect(richTextLabelMinimumSize(node(props), ctx()).x).toBe(37);
  });
});

// rich_text_label.cpp:1098
describe('richTextImageLeftPx', () => {
  it('adds the text origin, the place in the line and the line offset', () => {
    expect(richTextImageLeftPx(4, 20.25, 10.5)).toBe(34.75);
  });

  it('adds the text origin to the place first, in floats that step by 8 px at 1e8', () => {
    expect(richTextImageLeftPx(5.5, 1e8, -99999776)).toBe(232);
  });

  it('rounds the place in the line to 32-bit float', () => {
    expect(richTextImageLeftPx(0, 100000001.8125, -99999776)).toBe(224);
  });
});

describe('richTextLabelUnderlineAlpha', () => {
  it("reads the default theme's underline_alpha of 50 as half opacity", () => {
    expect(richTextLabelUnderlineAlpha(node({}))).toBe(0.5);
  });

  it('reads a theme override folded into n.constants as a percentage', () => {
    const base = node({});
    expect(
      richTextLabelUnderlineAlpha({ ...base, constants: { ...base.constants, underline_alpha: 80 } })
    ).toBe(0.8);
  });

  it('reads 0 as an invisible stroke', () => {
    const base = node({});
    expect(
      richTextLabelUnderlineAlpha({ ...base, constants: { ...base.constants, underline_alpha: 0 } })
    ).toBe(0);
  });
});

describe('runsReadBoxWidth', () => {
  const runsOf = (text: string) =>
    styledTextRuns(node({}), parsedProps({ text, bbcodeEnabled: true }), WHITE, 18, 200);

  it('is true for an [img] sized in percent of the box', () => {
    expect(runsReadBoxWidth(runsOf('[img=50%x25%]a.png[/img]'))).toBe(true);
  });

  it('is true for an [hr], whose default width is a percent of the box', () => {
    expect(runsReadBoxWidth(runsOf('[hr]'))).toBe(true);
  });

  it('is false for an [img] sized in pixels', () => {
    expect(runsReadBoxWidth(runsOf('[img=32]a.png[/img]'))).toBe(false);
  });

  it('is false for plain text', () => {
    expect(runsReadBoxWidth(runsOf('plain text'))).toBe(false);
  });
});
