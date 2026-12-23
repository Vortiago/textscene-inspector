/**
 * Tests `lineEditMinimumSize` against Godot 4.6.3 (`scene/gui/line_edit.cpp:2443-2477`) with numbers
 * derived by hand, never from the code: OpenSans_SemiBold's `hmtx` 'W' is 1936 units (`openSansMetrics.ts`),
 * 15.125 at size 16. The LineEdit margin is `round(4*scale)` = 4 on
 * all sides (`make_flat_stylebox`). LineEdit sets no line_spacing: the font height is 18 + 5 = 23.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fontFile } from '../../../../r3f/controls/native/text/sfntOutlines.testkit';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import type { StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import * as logger from '@textscene/utils/logger';
import type { LineEditProperties } from './types';
import type { FontResource } from '../../../../resources/fonts/font/types';
import { controlBidiOptions } from '../../../../r3f/controls/native/text/textBidiOptions';
import {
  shapeLineEditText,
  lineEditMinimumSize,
  lineEditTextTheme,
  resolveLineEditTextState,
  layoutLineEditContent,
  lineEditDrawnLayout,
  lineEditSelection,
  lineEditRightIconSize,
  lineEditCaretRect,
  lineEditTextureSlots,
  LINE_EDIT_THEME_FONT_KEY,
} from './nativeSolver';
import { OPEN_SANS_FONT_METRICS } from '../../../../r3f/controls/native/text/openSansFontMetrics';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { visualChars } from '../../../../r3f/controls/native/text/textLayout.testkit';
import type { TextLayoutResult } from '../../../../r3f/controls/native/text/textLayout';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import { INT32_MIN } from '../../../../godot/variant/intWidth';

const W_ADVANCE = 1936 * (16 / 2048); // 15.125
const FONT_HEIGHT = 23; // ceil(2189*16/2048) + ceil(600*16/2048)

function node(
  props: Partial<LineEditProperties>,
  styleBoxes: Record<string, StyleBoxFlatData> = {}
): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: 'L',
    node: controlNode('L', 'LineEdit', { name: 'L', ...props }),
    styleBoxes,
    // A local theme_override_colors/* reaches `resolveTextTheme` through `n.colors`, which the walker
    // fills unconditionally, not through props.
    colors: props.themeOverrideColors ?? {},
  });
}

function fontVariation(properties: Record<string, string>): FontResource {
  return { kind: 'variation', baseFont: null, fallbacks: [], properties };
}

function ctx(withMeasurer = true): SolveContext {
  return {
    theme: nativeTheme(1),
    measureText: withMeasurer ? measureText : null,
    combinedMinimumSize: () => ({ x: 0, y: 0 }),
  };
}

function flatStyleBox(overrides: Partial<StyleBoxFlatData> = {}): StyleBoxFlatData {
  return {
    bgColor: { r: 0, g: 0, b: 0, a: 1 },
    borderColor: { r: 0, g: 0, b: 0, a: 1 },
    borderWidth: { left: 0, top: 0, right: 0, bottom: 0 },
    cornerRadius: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    expandMargin: { left: 0, top: 0, right: 0, bottom: 0 },
    contentMargin: { left: 4, top: 4, right: 4, bottom: 4 },
    drawCenter: true,
    borderBlend: false,
    antiAliased: true,
    aaSize: 1,
    cornerDetail: 8,
    skew: { x: 0, y: 0 },
    shadowColor: { r: 0, g: 0, b: 0, a: 0.6 },
    shadowSize: 0,
    shadowOffset: { x: 0, y: 0 },
    ...overrides,
  };
}

describe('lineEditMinimumSize: StyleBox content margins + minimum_character_width*W-advance + font height', () => {
  it('is exactly minimum_character_width(4)*W-advance + margin(8), and fontHeight(23) + margin(8), by default', () => {
    const result = lineEditMinimumSize(node({}), ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE, 6);
    expect(result.y).toBe(8 + FONT_HEIGHT);
  });

  it('treats an absent measurer as "the W-advance contributes nothing", NOT the whole function failing: margin + font height alone still return', () => {
    const result = lineEditMinimumSize(node({}), ctx(false));
    expect(result).toEqual({ x: 8, y: 8 + FONT_HEIGHT });
  });

  it('reads a resolved theme_override_styles/normal content margin instead of the default theme', () => {
    const wide = flatStyleBox({ contentMargin: { left: 14, top: 6, right: 14, bottom: 6 } });
    const result = lineEditMinimumSize(node({}, { normal: wide }), ctx());
    expect(result.x).toBeCloseTo(28 + 4 * W_ADVANCE, 6);
    expect(result.y).toBe(12 + FONT_HEIGHT);
  });

  it(
    "takes the MAX of BOTH normal and read_only styles' margins, regardless of the node's OWN editable state " +
      '(`theme_cache.normal->get_minimum_size().max(theme_cache.read_only->get_minimum_size())`, line_edit.cpp:2475)',
    () => {
      const wideReadOnly = flatStyleBox({ contentMargin: { left: 20, top: 10, right: 20, bottom: 10 } });
      // editable defaults true and draws with "normal", but the minimum size still floors against read_only's wider box.
      const result = lineEditMinimumSize(node({}, { read_only: wideReadOnly }), ctx());
      expect(result.x).toBeCloseTo(40 + 4 * W_ADVANCE, 6);
      expect(result.y).toBe(20 + FONT_HEIGHT);
    }
  );

  it("is unaffected by the node's own text/placeholder content: LineEdit floors width on minimum_character_width, not on what is typed", () => {
    const withLongText = lineEditMinimumSize(
      node({ text: 'a much longer string than four characters' }),
      ctx()
    );
    const empty = lineEditMinimumSize(node({}), ctx());
    expect(withLongText).toEqual(empty);
  });

  it('takes the shaped height where a baseline offset moves the glyphs below the font height (`line_edit.cpp:2459`)', () => {
    // The shift is 0.5 * (18 + 5) = 11.5 below the baseline, so the line is ceil(18 + 11.5) = 30 tall.
    const lowered = fontVariation({ baseline_offset: '0.5' });
    const n: SolveNode = { ...node({ text: 'ab' }), fontOverrides: { [LINE_EDIT_THEME_FONT_KEY]: lowered } };
    expect(lineEditMinimumSize(n, ctx()).y).toBe(8 + 30);
  });

  it.each([
    [16, 68.5],
    [13, 57.1875],
    [21, 88],
  ])('is the width Godot 4.6.3 measures for a bare LineEdit at font size %i (%f)', (fontSize, godotWidth) => {
    const result = lineEditMinimumSize(node({ themeOverrideFontSizes: { font_size: fontSize } }), ctx());
    expect(result.x).toBe(godotWidth);
  });

  it('a theme_override_font_sizes/font_size override changes BOTH the W-advance and the font height', () => {
    const result = lineEditMinimumSize(node({ themeOverrideFontSizes: { font_size: 32 } }), ctx());
    // 'W' is 30.25 at size 32, but above SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE the engine rounds the
    // advance to a whole pixel (text_server_adv.cpp:3282-3283). Godot 4.6.3 gives
    // `ThemeDB.fallback_font.get_char_size(0x57, 32).x` = 30.0 and a bare LineEdit minimum (128, 53).
    const wAdvance32 = 30;
    const fontHeight32 = Math.ceil(2189 * (32 / 2048)) + Math.ceil(600 * (32 / 2048));
    expect(result.x).toBe(8 + 4 * wAdvance32);
    expect(result.y).toBe(8 + fontHeight32);
  });
});

describe('lineEditMinimumSize: expand_to_text_length (line_edit.cpp:2454-2457)', () => {
  // 'W' has no kerning partner in the vendored metrics (`kerning: {}`), so N
  // repeats shape to exactly N * W_ADVANCE, ceiled (`shaped_text_get_size`,
  // `shapedTextSizeWidthPx`). 6 * 15.125 = 90.75 -> ceil 91.
  const SIX_W_WIDTH = 91;

  it('floors width on ceil(shaped display text) + caret_width once it exceeds the 4-char floor', () => {
    const result = lineEditMinimumSize(node({ text: 'WWWWWW', expandToTextLength: true }), ctx());
    // caret_width theme constant defaults to 1 (default_theme.cpp:434); 8+91+1=100.
    expect(result.x).toBe(8 + SIX_W_WIDTH + 1);
    expect(result.y).toBe(8 + FONT_HEIGHT);
  });

  it('sizes to the PLACEHOLDER when text is empty: _shape() shapes whichever string using_placeholder selects', () => {
    const result = lineEditMinimumSize(node({ placeholderText: 'WWWWWW', expandToTextLength: true }), ctx());
    expect(result.x).toBe(8 + SIX_W_WIDTH + 1);
  });

  it('a caret_width theme override changes the added margin', () => {
    const n = {
      ...node({ text: 'WWWWWW', expandToTextLength: true }),
      constants: { ...node({}).constants, caret_width: 3 },
    };
    const result = lineEditMinimumSize(n, ctx());
    expect(result.x).toBe(8 + SIX_W_WIDTH + 3);
  });

  it('leaves width at the 4-char floor for a short string (the floor still wins the MAX)', () => {
    const withShort = lineEditMinimumSize(node({ text: 'W', expandToTextLength: true }), ctx());
    const withoutFlag = lineEditMinimumSize(node({ text: 'W' }), ctx());
    expect(withShort).toEqual(withoutFlag);
  });

  it("contributes nothing without a measurer, matching the em-space width's own fallback", () => {
    const result = lineEditMinimumSize(node({ text: 'WWWWWW', expandToTextLength: true }), ctx(false));
    expect(result).toEqual({ x: 8, y: 8 + FONT_HEIGHT });
  });
});

describe('lineEditMinimumSize: right_icon / clear_button_enabled contribution (line_edit.cpp:2459-2472)', () => {
  it("adds a right_icon's ORIGINAL_SIZE natural width, and floors height at it when taller than the font", () => {
    const n = { ...node({}), textureSlots: { right_icon: { x: 32, y: 40 } } };
    const result = lineEditMinimumSize(n, ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE + 32, 6);
    expect(result.y).toBe(8 + 40); // icon height (40) beats FONT_HEIGHT (23)
  });

  it('a shorter icon does not shrink the font-height floor', () => {
    const n = { ...node({}), textureSlots: { right_icon: { x: 32, y: 16 } } };
    const result = lineEditMinimumSize(n, ctx());
    expect(result.y).toBe(8 + FONT_HEIGHT);
  });

  it('clear_button_enabled contributes the vendored 16x16 clear icon even with NO text at all', () => {
    const result = lineEditMinimumSize(node({ clearButtonEnabled: true }), ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE + 16, 6);
  });

  it('the vendored clear icon is 24x24 at theme scale 1.5: the same minimum as a themed 24x24 icon', () => {
    const at15: SolveContext = { ...ctx(), theme: nativeTheme(1.5) };
    const plain = node({ clearButtonEnabled: true });
    const themed = { ...plain, textureSlots: { clear: { x: 24, y: 24 } } };

    expect(lineEditMinimumSize(plain, at15)).toEqual(lineEditMinimumSize(themed, at15));
  });

  it('a themed "clear" icon overrides the vendored 16x16 natural size', () => {
    const n = { ...node({ clearButtonEnabled: true }), textureSlots: { clear: { x: 24, y: 24 } } };
    const result = lineEditMinimumSize(n, ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE + 24, 6);
  });

  it('right_icon and clear_button_enabled together take the MAX of the two widths, not their sum', () => {
    const n = {
      ...node({ clearButtonEnabled: true }),
      textureSlots: { right_icon: { x: 10, y: 10 }, clear: { x: 16, y: 16 } },
    };
    const result = lineEditMinimumSize(n, ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE + 16, 6);
  });
});

describe('lineEditRightIconSize: LineEdit::_get_right_icon_size (line_edit.cpp:373-406)', () => {
  it('ORIGINAL_SIZE returns the natural size unchanged, ignoring scale/controlSize/fontHeight', () => {
    expect(
      lineEditRightIconSize(
        { x: 32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_ORIGINAL_SIZE,
        23,
        { x: 999, y: 999 },
        0.1
      )
    ).toEqual({
      x: 32,
      y: 16,
    });
  });

  it('FIT_TO_TEXT returns a square of the font height, ignoring the natural size', () => {
    expect(
      lineEditRightIconSize(
        { x: 32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_TEXT,
        23,
        { x: 999, y: 999 },
        1
      )
    ).toEqual({
      x: 23,
      y: 23,
    });
  });

  it("FIT_TO_LINE_EDIT scales to the control's own height, preserving aspect, when it fits the width", () => {
    // icon_width = 32*30/16 = 60 (<= control width 100, no clamp); icon_height = 30.
    expect(
      lineEditRightIconSize(
        { x: 32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 100, y: 30 },
        1
      )
    ).toEqual({ x: 60, y: 30 });
  });

  it("FIT_TO_LINE_EDIT clamps to the control's own width once the height-driven width overflows it", () => {
    // icon_width = 32*30/16 = 60 > control width 40 -> icon_width=40, icon_height = 16*40/32 = 20.
    expect(
      lineEditRightIconSize(
        { x: 32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 40, y: 30 },
        1
      )
    ).toEqual({ x: 40, y: 20 });
  });

  it('FIT_TO_LINE_EDIT keeps the sign of a negative natural size', () => {
    // icon_width = -32*30/16 = -60, never over the control width; icon_height = 30.
    expect(
      lineEditRightIconSize(
        { x: -32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 40, y: 30 },
        1
      )
    ).toEqual({ x: -60, y: 30 });
  });

  it('FIT_TO_LINE_EDIT applies right_icon_scale to its own result only', () => {
    expect(
      lineEditRightIconSize(
        { x: 32, y: 16 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 100, y: 30 },
        0.5
      )
    ).toEqual({ x: 30, y: 15 });
  });

  it('FIT_TO_LINE_EDIT gives a flat icon the whole width (line_edit.cpp:391-399)', () => {
    expect(
      lineEditRightIconSize(
        { x: 30, y: 0 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 240, y: 40 },
        1
      )
    ).toEqual({ x: 240, y: 0 });
  });

  it('FIT_TO_LINE_EDIT gives an icon with no width the whole height', () => {
    expect(
      lineEditRightIconSize(
        { x: 0, y: 30 },
        LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT,
        23,
        { x: 240, y: 40 },
        1
      )
    ).toEqual({ x: 0, y: 40 });
  });
});

describe('lineEditCaretRect: the caret_force_displayed static-preview position (line_edit.cpp:1552-1611)', () => {
  const MARGIN = { left: 4, top: 4, right: 4, bottom: 4 };
  const RECT = { x: 200, y: 30 };
  // The LEFT test of layoutLineEditContent uses the same formula: yArea = trunc(30-4-4) = 22,
  // y = trunc(4+(22-23)/2) = 3, with `fontHeightPx` standing in for `text_height`.

  it('when real text is showing, sits at the SAME pen-start x the text itself uses (shaped_text_get_carets at column 0)', () => {
    const rect = lineEditCaretRect({
      rectSize: RECT,
      styleMargin: MARGIN,
      alignment: 1, // CENTER, ignored: only the placeholder branch reads alignment.
      fontHeightPx: 23,
      isPlaceholder: false,
      textPenX: 75, // the caller's content.textOffset.x.
      rightIconRawWidthPx: 0,
      ofsMaxPx: 192,
      caretWidthPx: 1,
    });
    expect(rect).toEqual({ x: 75, y: 3, w: 1, h: 23 });
  });

  it('LEFT/FILL fallback (placeholder/empty): sits at the left margin, unaffected by an icon', () => {
    const rect = lineEditCaretRect({
      rectSize: RECT,
      styleMargin: MARGIN,
      alignment: 0,
      fontHeightPx: 23,
      isPlaceholder: true,
      textPenX: 999, // must be ignored in the fallback branch.
      rightIconRawWidthPx: 32,
      ofsMaxPx: 192,
      caretWidthPx: 1,
    });
    expect(rect.x).toBe(4);
    expect(rect.y).toBe(3);
  });

  it('CENTER fallback: centres against the RAW right_icon width only (not the clear button, not text)', () => {
    // total_margin=8; inner=trunc(200-8-32)=160; center=trunc(160/2)=80; x=4+80=84.
    const rect = lineEditCaretRect({
      rectSize: RECT,
      styleMargin: MARGIN,
      alignment: 1,
      fontHeightPx: 23,
      isPlaceholder: true,
      textPenX: 0,
      rightIconRawWidthPx: 32,
      ofsMaxPx: 192,
      caretWidthPx: 1,
    });
    expect(rect.x).toBe(84);
  });

  it('CENTER fallback with no icon: inner=trunc(200-8-0)=192; center=96; x=4+96=100', () => {
    const rect = lineEditCaretRect({
      rectSize: RECT,
      styleMargin: MARGIN,
      alignment: 1,
      fontHeightPx: 23,
      isPlaceholder: true,
      textPenX: 0,
      rightIconRawWidthPx: 0,
      ofsMaxPx: 192,
      caretWidthPx: 1,
    });
    expect(rect.x).toBe(100);
  });

  it('RIGHT fallback: sits exactly at ofs_max', () => {
    const rect = lineEditCaretRect({
      rectSize: RECT,
      styleMargin: MARGIN,
      alignment: 2,
      fontHeightPx: 23,
      isPlaceholder: true,
      textPenX: 0,
      rightIconRawWidthPx: 0,
      ofsMaxPx: 176,
      caretWidthPx: 1,
    });
    expect(rect.x).toBe(176);
  });
});

describe('lineEditTextureSlots: right_icon (own scope) + the themed "clear" icon', () => {
  it('requests right_icon under its own property key when authored', () => {
    const requests = lineEditTextureSlots(
      controlNode('L', 'LineEdit', { name: 'L', rightIcon: 'ExtResource("1_icon")' })
    );
    expect(requests).toContainEqual({ key: 'right_icon', ref: 'ExtResource("1_icon")' });
  });

  it('requests the "clear" theme icon only when the theme walk resolved one', () => {
    const node = controlNode('L', 'LineEdit', { name: 'L' });
    expect(lineEditTextureSlots(node, {})).toEqual([]);
    const themed = {
      clear: {
        ref: 'ExtResource("1_clear")',
        resources: { externalResources: [], internalResources: [] },
        isHeldLocally: true,
      },
    };
    expect(lineEditTextureSlots(node, themed)).toContainEqual({
      key: 'clear',
      ref: 'ExtResource("1_clear")',
      scope: themed.clear.resources,
      isHeldLocally: themed.clear.isHeldLocally,
    });
  });

  it('requests neither when nothing is authored/themed', () => {
    const node = controlNode('L', 'LineEdit', { name: 'L' });
    expect(lineEditTextureSlots(node)).toEqual([]);
  });
});

describe('resolveLineEditTextState: which theme_override_colors key/default this node reads', () => {
  it('is "placeholder" whenever the displayed string IS the placeholder, regardless of editable', () => {
    expect(resolveLineEditTextState(true, true)).toBe('placeholder');
    expect(resolveLineEditTextState(false, true)).toBe('placeholder');
  });

  it('is "read_only" for real text on a non-editable field', () => {
    expect(resolveLineEditTextState(false, false)).toBe('read_only');
  });

  it('is "normal" for real text on an editable field (the default)', () => {
    expect(resolveLineEditTextState(true, false)).toBe('normal');
    expect(resolveLineEditTextState(undefined, false)).toBe('normal');
  });
});

describe('lineEditTextTheme: font_color / font_uneditable_color / font_placeholder_color key mapping', () => {
  it('resolves control_font_color (0.875, opaque) for the normal state', () => {
    expect(lineEditTextTheme(node({}), {} as LineEditProperties, 'normal')).toEqual({
      fontSizePx: 16,
      color: { r: 0.875, g: 0.875, b: 0.875, a: 1 },
    });
  });

  it('resolves control_font_disabled_color (alpha 0.5) for font_uneditable_color, the read_only state', () => {
    expect(lineEditTextTheme(node({}), {} as LineEditProperties, 'read_only').color).toEqual({
      r: 0.875,
      g: 0.875,
      b: 0.875,
      a: 0.5,
    });
  });

  it('resolves control_font_placeholder_color (alpha 0.6) for the placeholder state', () => {
    // default_theme.cpp:107,425: control_font_placeholder_color.
    expect(lineEditTextTheme(node({}), {} as LineEditProperties, 'placeholder').color).toEqual({
      r: 0.875,
      g: 0.875,
      b: 0.875,
      a: 0.6,
    });
  });

  it('a theme_override_colors/font_placeholder_color override wins over the default', () => {
    const props = {
      themeOverrideColors: { font_placeholder_color: { r: 1, g: 0, b: 0, a: 1 } },
    } as unknown as LineEditProperties;
    expect(lineEditTextTheme(node(props), props, 'placeholder').color).toEqual({
      r: 1,
      g: 0,
      b: 0,
      a: 1,
    });
  });

  it('theme_override_font_sizes/font_size overrides the theme default for EVERY state', () => {
    const props = { themeOverrideFontSizes: { font_size: 24 } } as unknown as LineEditProperties;
    expect(lineEditTextTheme(node(props), props, 'normal').fontSizePx).toBe(24);
    expect(lineEditTextTheme(node(props), props, 'read_only').fontSizePx).toBe(24);
    expect(lineEditTextTheme(node(props), props, 'placeholder').fontSizePx).toBe(24);
  });
});

describe('layoutLineEditContent: NOTIFICATION_DRAW x_ofs/y_ofs (line_edit.cpp:1392-1427)', () => {
  const MARGIN = { left: 4, top: 4, right: 4, bottom: 4 };

  it('LEFT (default): x_ofs is exactly the left margin', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(result.textOffset.x).toBe(4);
    // y_ofs = style->get_offset().y + (y_area - text_height) / 2 (line_edit.cpp:1427), truncated
    // toward zero on assignment to `int y_ofs`: trunc(4 + (22 - 23) / 2) = trunc(3.5) = 3.
    expect(result.textOffset.y).toBe(3);
  });

  it("y_ofs includes the ACTIVE style's own TOP margin: `style->get_offset().y` (style_box.cpp:87-89), not just the text/area centring term", () => {
    // A margin-heavy style shifts y_ofs down by its own top margin, while the centring term
    // (y_area - text_height)/2 matches the LEFT case above.
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 38 },
      styleMargin: { left: 4, top: 12, right: 4, bottom: 4 },
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    // y_area = trunc(38 - 12 - 4) = 22; y_ofs = trunc(12 + (22 - 23) / 2) = trunc(11.5) = 11.
    expect(result.textOffset.y).toBe(11);
  });

  it("FILL shares LEFT's branch exactly (line_edit.cpp:1398-1399 falls through the same case)", () => {
    const left = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    const fill = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 3,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(fill).toEqual(left);
  });

  it('CENTER: x_ofs centres the text within the margin-inset box, truncating toward zero like the C++ int casts', () => {
    // total_margin=8; diff = trunc(200-8-50)=142; centered=trunc(142/2)=71; x_ofs=4+71=75.
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(result.textOffset.x).toBe(75);
  });

  it('CENTER: floors the shift at 0 rather than going negative for text wider than the box', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 20, y: 30 },
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 500,
      textHeightPx: 23,
    });
    expect(result.textOffset.x).toBe(4); // MAX(0, negative) -> 0, + marginLeft
  });

  it('RIGHT: x_ofs right-aligns against the right margin, ceiling the reserved text width', () => {
    // candidate = trunc(200 - ceil(4+50)) = trunc(200-54) = 146; MAX(4, 146) = 146.
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(result.textOffset.x).toBe(146);
  });

  it('RIGHT: floors at the left margin rather than pushing past it for a very wide run', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 20, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 500,
      textHeightPx: 23,
    });
    expect(result.textOffset.x).toBe(4);
  });

  it('without an icon, ofsMaxPx is width minus the right margin', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(result.ofsMaxPx).toBe(196);
  });
});

describe('layoutLineEditContent: right_icon/clear-button inset (line_edit.cpp:1444-1485)', () => {
  const MARGIN = { left: 4, top: 4, right: 4, bottom: 4 };

  it.each([
    ['LEFT', 0],
    ['CENTER', 1],
    ['RIGHT', 2],
  ])('%s: a width that is no number leaves no pen room, as its int cast gives', (_name, alignment) => {
    const { ofsMaxPx, textOffset } = layoutLineEditContent({
      rectSize: { x: 240, y: 72 },
      styleMargin: MARGIN,
      alignment,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: NaN,
    });
    expect(ofsMaxPx).toBe(INT32_MIN);
    expect(textOffset.x).not.toBeNaN();
  });

  it('keeps the text in place under RTL for a width that is no number', () => {
    const { textOffset } = layoutLineEditContent({
      rectSize: { x: 240, y: 72 },
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: NaN,
      rtl: true,
    });
    expect(textOffset.x).toBe(186);
  });

  it.each([
    // max(4 + 20.75, 200 - 4 - 180)
    ['LEFT', 0, 180, 24],
    // 4 + trunc(200 - 8 - 50 - 20.75) / 2, then 20.75 more
    ['CENTER', 1, 50, 84],
  ])('%s: x_ofs is an int under RTL too', (_name, alignment, textWidthPx, x) => {
    const { textOffset } = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment,
      textWidthPx,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 20.75,
      rtl: true,
    });
    expect(textOffset.x).toBe(x);
  });

  it('LEFT: an icon narrows ofsMaxPx but never moves x_ofs off the left margin', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 20,
    });
    expect(result.textOffset.x).toBe(4);
    expect(result.ofsMaxPx).toBe(176); // trunc(200-4-20)
  });

  it("CENTER: an icon's width is subtracted from the centring budget too", () => {
    // total_margin=8; diff=trunc(200-8-50-20)=122; centered=trunc(122/2)=61; x=4+61=65.
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 20,
    });
    expect(result.textOffset.x).toBe(65);
  });

  it('RIGHT: x_ofs shifts left by BOTH the icon width AND the right margin again (line_edit.cpp:1477, ported as written)', () => {
    // base (pre-icon) = max(4, trunc(200-ceil(4+50))) = 146.
    // with icon: max(4, trunc(146-20-4)) = 122.
    const result = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 20,
    });
    expect(result.textOffset.x).toBe(122);
  });

  it('RIGHT: floors at the left margin rather than going negative for a wide icon', () => {
    const result = layoutLineEditContent({
      rectSize: { x: 60, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 10,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 50,
    });
    expect(result.textOffset.x).toBe(4);
  });

  it('hasIcon:false ignores a stray iconWidthPx entirely: the no-icon formulas apply exactly', () => {
    const withIcon = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: false,
      iconWidthPx: 999,
    });
    const without = layoutLineEditContent({
      rectSize: { x: 200, y: 30 },
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    expect(withIcon).toEqual(without);
  });
});

describe(`lineEditMinimumSize: resolves this LineEdit's own theme font key ("${LINE_EDIT_THEME_FONT_KEY}", default_theme.cpp:419)`, () => {
  // An unresolvable font's warn is the observable proof here (`resolveNodeFontMetrics.test.ts`).
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('a theme_override_fonts/font local override is fed to BOTH the em-space TextMeasurer call and the font-height floor', () => {
    const unresolvableFont = fontFile(undefined);
    const n: SolveNode = { ...node({}), fontOverrides: { [LINE_EDIT_THEME_FONT_KEY]: unresolvableFont } };
    lineEditMinimumSize(n, ctx());
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('a local override under a different key is not consulted', () => {
    const unresolvableFont = fontFile(undefined);
    const n: SolveNode = { ...node({}), fontOverrides: { normal_font: unresolvableFont } };
    lineEditMinimumSize(n, ctx());
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('layoutLineEditContent: RTL layout (line_edit.cpp:1397-1421,1455-1483)', () => {
  const MARGIN = { left: 4, top: 4, right: 4, bottom: 4 };
  const BOX = { x: 200, y: 30 };

  it('LEFT/FILL take the RIGHT arm under RTL (:1399-1403)', () => {
    // `MAX(margin_left, int(size.width - ceil(margin_right + text_width)))`:
    // trunc(200 - ceil(4 + 50)) = 146; MAX(4, 146) = 146.
    for (const alignment of [0, 3]) {
      const result = layoutLineEditContent({
        rectSize: BOX,
        styleMargin: MARGIN,
        alignment,
        textWidthPx: 50,
        textHeightPx: 23,
        rtl: true,
      });
      expect(result.textOffset.x).toBe(146);
    }
  });

  it('RIGHT takes the LEFT arm under RTL (:1415-1419)', () => {
    const result = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 2,
      textWidthPx: 50,
      textHeightPx: 23,
      rtl: true,
    });
    expect(result.textOffset.x).toBe(4);
  });

  it('CENTER is unbranched on RTL without an icon (:1406-1414)', () => {
    const ltr = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 50,
      textHeightPx: 23,
    });
    const rtl = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 50,
      textHeightPx: 23,
      rtl: true,
    });
    expect(rtl.textOffset.x).toBe(ltr.textOffset.x);
  });

  it('leaves ofs_max at the right margin under RTL: the icon is subtracted only when !rtl (:1481-1483)', () => {
    const result = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 16,
      rtl: true,
    });
    expect(result.ofsMaxPx).toBe(196);
  });

  it('floors x_ofs at the left margin PLUS the icon width under RTL (:1473-1474)', () => {
    // Alignment arm first: MAX(4, trunc(200 - ceil(4 + 190))) = MAX(4, 6) = 6;
    // then MAX(margin_left + icon_width, x_ofs) = MAX(20, 6) = 20.
    const result = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 190,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 16,
      rtl: true,
    });
    expect(result.textOffset.x).toBe(20);
  });

  it('adds the icon width to CENTER under RTL (:1469-1471)', () => {
    // diff = trunc(200 - 8 - 50 - 16) = 126; centered = 63; x_ofs = 4 + 63 = 67; + 16 = 83.
    const result = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 1,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 16,
      rtl: true,
    });
    expect(result.textOffset.x).toBe(83);
  });

  it('keeps ofs_max at the right margin under RTL, where the icon sits on the left', () => {
    const ltr = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 16,
    });
    const rtl = layoutLineEditContent({
      rectSize: BOX,
      styleMargin: MARGIN,
      alignment: 0,
      textWidthPx: 50,
      textHeightPx: 23,
      hasIcon: true,
      iconWidthPx: 16,
      rtl: true,
    });
    // `ofs_max -= icon width` only while `!rtl` (:1481-1483).
    expect(ltr.ofsMaxPx).toBe(180);
    expect(rtl.ofsMaxPx).toBe(196);
  });
});

describe('lineEditCaretRect: RTL layout (line_edit.cpp:1560-1584)', () => {
  const MARGIN = { left: 4, top: 4, right: 4, bottom: 4 };
  const BASE = {
    rectSize: { x: 200, y: 30 },
    styleMargin: MARGIN,
    fontHeightPx: 23,
    isPlaceholder: true,
    textPenX: 146,
    rightIconRawWidthPx: 0,
    ofsMaxPx: 196,
    caretWidthPx: 1,
  };

  it('the placeholder fallback puts LEFT/FILL at ofs_max under RTL (:1562-1568)', () => {
    for (const alignment of [0, 3]) {
      expect(lineEditCaretRect({ ...BASE, alignment, rtl: true }).x).toBe(196);
    }
  });

  it('the placeholder fallback puts RIGHT at x_ofs under RTL (:1578-1584)', () => {
    expect(lineEditCaretRect({ ...BASE, alignment: 2, rtl: true }).x).toBe(146);
  });

  it('CENTER carries no RTL arm (:1569-1577)', () => {
    expect(lineEditCaretRect({ ...BASE, alignment: 1, rtl: true }).x).toBe(
      lineEditCaretRect({ ...BASE, alignment: 1 }).x
    );
  });

  it('real text still rides the pen x under RTL: the fallback is gated on using_placeholder (:1555)', () => {
    expect(lineEditCaretRect({ ...BASE, alignment: 0, isPlaceholder: false, rtl: true }).x).toBe(146);
  });
});

describe('lineEditDrawnLayout: the glyphs the draw loop keeps (line_edit.cpp:1512-1545)', () => {
  const line = (
    advances: number[]
  ): import('../../../../r3f/controls/native/text/textLayout').TextLineLayout => ({
    paragraphIndex: 0,
    ascentPx: 15,
    descentPx: 5,
    text: advances.map((_, i) => String.fromCharCode(97 + i)).join(''),
    widthPx: advances.reduce((a, b) => a + b, 0),
    glyphs: advances.map((advance, i) => ({
      char: String.fromCharCode(97 + i),
      x: advances.slice(0, i).reduce((a, b) => a + b, 0),
      advance,
      glyph: null,
      fontMetrics: OPEN_SANS_FONT_METRICS,
      fontSizePx: 16,
    })),
  });
  const layoutOf = (advances: number[]) => ({
    shapedText: 'x'.repeat(advances.length),
    lines: [line(advances)],
    linePitchPx: 20,
    fontHeightPx: 20,
    lineSpacingPx: 0,
    widthPx: advances.reduce((a, b) => a + b, 0),
    heightPx: 20,
    baselineOffsetPx: 15,
    fontMetrics: OPEN_SANS_FONT_METRICS,
  });
  const drawn = (advances: number[], penX: number, ofsMax: number) =>
    lineEditDrawnLayout(layoutOf(advances), penX, ofsMax).lines[0]!.glyphs.map((g) => g.char);

  it('keeps every glyph of a line that ends inside ofs_max', () => {
    expect(drawn([10, 10, 10], 4, 34)).toEqual(['a', 'b', 'c']);
  });

  it('drops a glyph whole when its advance box ends past ofs_max', () => {
    expect(drawn([10, 10, 10], 4, 33)).toEqual(['a', 'b']);
  });

  it('keeps a glyph that ends exactly on ofs_max, and stops the walk there', () => {
    expect(drawn([10, 10, 10], 4, 24)).toEqual(['a', 'b']);
  });

  it('stops at the first dropped glyph, since its advance already carries the pen past ofs_max', () => {
    expect(drawn([10, 30, 4], 0, 36)).toEqual(['a']);
  });

  it('keeps the line width the alignment used', () => {
    expect(lineEditDrawnLayout(layoutOf([10, 10, 10]), 4, 20).lines[0]!.widthPx).toBe(30);
  });
});

describe('lineEditSelection: the rect and the glyphs a selection covers (line_edit.cpp:1491-1506,1534)', () => {
  const advances = [10, 10, 10, 10];
  const layout = {
    shapedText: 'abcd',
    lines: [
      {
        paragraphIndex: 0,
        ascentPx: 15,
        descentPx: 5,
        text: 'abcd',
        widthPx: 40,
        glyphs: advances.map((advance, i) => ({
          char: 'abcd'[i]!,
          x: i * 10,
          advance,
          sourceIndex: i,
          glyph: null,
          fontMetrics: OPEN_SANS_FONT_METRICS,
          fontSizePx: 16,
        })),
      },
    ],
    linePitchPx: 20,
    fontHeightPx: 20,
    lineSpacingPx: 0,
    widthPx: 40,
    heightPx: 20,
    baselineOffsetPx: 15,
    fontMetrics: OPEN_SANS_FONT_METRICS,
  };
  const chars = (result: TextLayoutResult) => result.lines[0]!.glyphs.map((glyph) => glyph.char).join('');

  it('spans the covered glyphs from the pen origin', () => {
    expect(lineEditSelection(layout, { begin: 0, end: 2 }, 4, 100).rect).toEqual({ x: 4, w: 20 });
  });

  it('splits the glyphs into the covered and the rest', () => {
    const { selected, unselected } = lineEditSelection(layout, { begin: 1, end: 3 }, 0, 100);
    expect([chars(selected), chars(unselected)]).toEqual(['bc', 'ad']);
  });

  it('clips the rect to ofs_max', () => {
    expect(lineEditSelection(layout, { begin: 0, end: 4 }, 0, 25).rect).toEqual({ x: 0, w: 25 });
  });

  it('has no rect for an empty selection', () => {
    expect(lineEditSelection(layout, { begin: 0, end: 0 }, 0, 100).rect).toBeNull();
  });
});

describe('shapeLineEditText: direction, language and structured override (line_edit.cpp:3104-3112)', () => {
  /** The shaped line's glyph characters, left to right. */
  function visual(props: Partial<LineEditProperties>, overrides: Partial<SolveNode> = {}): string {
    const n = { ...node(props), ...overrides };
    return visualChars(
      shapeLineEditText(props.text ?? '', props, {
        fontSizePx: 16,
        fontMetrics: OPEN_SANS_FONT_METRICS,
        ...controlBidiOptions(n.node.properties as LineEditProperties, n),
      }).lines[0]!
    );
  }

  it('shapes an RTL paragraph with `!` at the visual left', () => {
    expect(visual({ text: 'Hello!', textDirection: 2 })).toBe('!Hello');
  });

  it('shapes an INHERITED paragraph at the layout direction', () => {
    expect(visual({ text: 'Hello!', textDirection: 3 }, { rtl: true })).toBe('!Hello');
    expect(visual({ text: 'Hello!', textDirection: 0 }, { rtl: true })).toBe('Hello!');
  });

  it('takes a neutral paragraph from the language', () => {
    expect(visual({ text: '123!', textDirection: 0, language: 'he' })).toBe('!123');
  });

  it('keeps the FILE segments in logical order, left to right', () => {
    expect(visual({ text: 'שלום/abc', textDirection: 2, structuredTextBidiOverride: 2 })).toBe('םולש/abc');
  });
});

// `_shape` adds the text to one shaped text and never breaks it (line_edit.cpp:3104-3112).
describe('shapeLineEditText — a line break', () => {
  it('keeps the text on one line', () => {
    const layout = shapeLineEditText('Ab\ncd', {}, { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS });
    expect(layout.lines.map((line) => line.text)).toEqual(['Ab\ncd']);
  });
});
