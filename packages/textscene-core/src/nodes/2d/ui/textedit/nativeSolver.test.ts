/**
 * TextEdit's native rect solver against `scene/gui/text_edit.cpp` (Godot 4.6.3).
 * Expected numbers are cited beside each assertion.
 */
import { describe, expect, it } from 'vitest';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import {
  resolveTextEditStyleState,
  textEditRowHeightPx,
  textEditWrapWidthPx,
  shapeTextEditLines,
  textEditMinimumSize,
  defineTextEditRows,
  textEditMinimumSizeWith,
  textEditShape,
  layoutTextEditDrawBand,
  textEditCurrentLineXPx,
  textEditRowOriginXPx,
  textEditTabStopsPx,
  textEditRowBandTopPx,
  textEditColorRunLine,
  textEditRowBaselinePx,
  textEditRowTextTopPx,
  textEditCaretRect,
  textEditWrapIndentPx,
  textEditFirstIndentRow,
  textEditDrawnLines,
  textEditDrawnGlyphs,
  textEditRowColorRuns,
  textEditCapSpanAlpha,
  textEditLineSpacingPx,
  textEditWrapOffsetPx,
} from './nativeSolver';
import { withVariation } from '../../../../r3f/controls/native/text/fontMetrics';
import { defaultThemeAt } from '../../../../godot/scene/defaultTheme/defaultTheme';
import { defaultStyleBoxesOf } from '../../../../r3f/controls/native/defaultThemeRecords';
import { OPEN_SANS_FONT_METRICS } from '../../../../r3f/controls/native/text/openSansFontMetrics';
import type { TextEditProperties } from './types';
import { controlProps } from '../control/testing/controlProps';
import { controlBidiOptions } from '../../../../r3f/controls/native/text/textBidiOptions';
import { StructuredTextParser } from '../../../../godot/text/textServerEnums';
import type { GlyphPlacement } from '../../../../r3f/controls/native/text/textLayout';
import { visualChars } from '../../../../r3f/controls/native/text/textLayout.testkit';

const THEME = nativeTheme(1);
/** TextEdit's `normal` and `read_only`, the same boxes as LineEdit's (`default_theme.cpp:453-455`). */
const TEXT_EDIT_BOXES = defaultStyleBoxesOf(defaultThemeAt(1)).TextEdit!;

function ctx(): SolveContext {
  return {
    theme: THEME,
    measureText: null,
    combinedMinimumSize: () => ({ x: 0, y: 0 }),
  };
}

function node(props: Partial<TextEditProperties>): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: 'T',
    node: controlNode('T', 'TextEdit', { name: 'T', ...props }),
  });
}

describe('textEditLineSpacingPx and textEditWrapOffsetPx', () => {
  it('read the default theme: line_spacing 4 and wrap_offset 10 at scale 1', () => {
    expect(textEditLineSpacingPx(node({}))).toBe(4);
    expect(textEditWrapOffsetPx(node({}))).toBe(10);
  });

  it('read a theme override folded into n.constants', () => {
    const base = node({});
    const n = { ...base, constants: { ...base.constants, line_spacing: 9, wrap_offset: 3 } };
    expect(textEditLineSpacingPx(n)).toBe(9);
    expect(textEditWrapOffsetPx(n)).toBe(3);
  });

  it('throw on a node without the items', () => {
    expect(() => textEditLineSpacingPx({ ...node({}), constants: {} })).toThrow(/line_spacing/);
  });
});

describe('resolveTextEditStyleState', () => {
  it('defaults to normal (editable defaults true)', () => {
    expect(resolveTextEditStyleState(undefined)).toBe('normal');
  });
  it('reads read_only when editable is explicitly false', () => {
    expect(resolveTextEditStyleState(false)).toBe('read_only');
  });
});

describe('textEditRowHeightPx', () => {
  const rowsOf = (lines: string[], fontMetrics = OPEN_SANS_FONT_METRICS) =>
    shapeTextEditLines(lines, { fontSizePx: 24, fontMetrics });

  // text_edit.cpp:4103: MAX(text.get_line_height() + theme_cache.line_spacing, 1).
  it('is the font height plus the line_spacing constant', () => {
    const withoutSpacing = textEditRowHeightPx(rowsOf(['a']), OPEN_SANS_FONT_METRICS, 24, 0);
    expect(textEditRowHeightPx(rowsOf(['a']), OPEN_SANS_FONT_METRICS, 24, 4)).toBe(withoutSpacing + 4);
  });

  // `:364-366`: a line's height is the larger of the font height and each of its rows.
  it('grows every row to a row taller than the font: a hex-code box of 30 px at 24 px', () => {
    // Ascent 18 px and descent 6 px at 24 px, without `一`.
    const short = {
      ...OPEN_SANS_FONT_METRICS,
      ascent: 1536,
      descent: 512,
      hasGlyph: (ch: string) => ch !== '一',
    };
    // ceil(25.5 + 6) for the box line, over the font's 18 + 6.
    expect(textEditRowHeightPx(rowsOf(['a', 'A一B'], short), short, 24, 0)).toBe(32);
  });

  it('floors at 1 for a degenerate zero-size font pitch', () => {
    const empty = { ...OPEN_SANS_FONT_METRICS, ascent: 0, descent: 0 };
    expect(textEditRowHeightPx([], empty, 1, 0)).toBe(1);
  });
});

describe('textEditWrapWidthPx', () => {
  const INSETS = {
    styleMinWidthPx: 8,
    gutterBandWidthPx: 0,
    minimapWidthPx: 80,
    drawMinimap: false,
    wrapOffsetPx: 10,
  };
  // text_edit.cpp:8536-8543.
  it('subtracts style margins, gutters and wrap_offset', () => {
    expect(textEditWrapWidthPx(300, { ...INSETS, drawMinimap: false, verticalBarWidthPx: 0 })).toBe(
      300 - 8 - 10
    );
  });
  it('additionally subtracts the minimap width when draw_minimap is true', () => {
    expect(textEditWrapWidthPx(300, { ...INSETS, drawMinimap: true, verticalBarWidthPx: 0 })).toBe(
      300 - 8 - 80 - 10
    );
  });
  it('truncates a fractional result toward zero, matching the C++ int assignment', () => {
    expect(textEditWrapWidthPx(300.7, { ...INSETS, drawMinimap: false, verticalBarWidthPx: 0 })).toBe(
      Math.trunc(300.7 - 8 - 10)
    );
  });
  it('subtracts the vertical scroll bar width when one is given (:8541-8543)', () => {
    expect(textEditWrapWidthPx(300, { ...INSETS, drawMinimap: false, verticalBarWidthPx: 8 })).toBe(
      300 - 8 - 8 - 10
    );
  });
  it('subtracts nothing for a bar width of 0', () => {
    expect(textEditWrapWidthPx(300, { ...INSETS, drawMinimap: false, verticalBarWidthPx: 0 })).toBe(
      300 - 8 - 10
    );
  });
});

describe('shapeTextEditLines', () => {
  it('shapes each buffer line independently, one row per line when unwrapped', () => {
    const result = shapeTextEditLines(['a', 'bb'], { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS });
    expect(result).toHaveLength(2);
    expect(result[0]!.startRow).toBe(0);
    expect(result[0]!.layout.lines).toHaveLength(1);
    expect(result[1]!.startRow).toBe(1);
  });
  it("preserveControl threads through to each line's own shapeText call (Text::set_draw_control_chars, text_edit.cpp:292)", () => {
    const dropped = shapeTextEditLines(['AB'], { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS });
    const boxed = shapeTextEditLines(['AB'], {
      fontSizePx: 16,
      fontMetrics: OPEN_SANS_FONT_METRICS,
      preserveControl: true,
    });
    expect(dropped[0]!.layout.lines[0]!.glyphs[1]!.controlCodepoint).toBeUndefined();
    expect(boxed[0]!.layout.lines[0]!.glyphs[1]!.controlCodepoint).toBe(0x0001);
  });
  it('still occupies one row for an empty buffer line (a blank line is not zero rows)', () => {
    const result = shapeTextEditLines(['a', '', 'b'], {
      fontSizePx: 16,
      fontMetrics: OPEN_SANS_FONT_METRICS,
    });
    expect(result.map((l) => l.startRow)).toEqual([0, 1, 2]);
    expect(result[1]!.layout.lines[0]!.glyphs).toHaveLength(0);
  });
  it.each([1, 2, 3])(
    'keeps the spaces at a soft wrap under autowrap %i (text_edit.cpp:8550-8564)',
    (mode) => {
      const [entry] = shapeTextEditLines(['Hello,  World! Again'], {
        fontSizePx: 16,
        fontMetrics: OPEN_SANS_FONT_METRICS,
        wrapMode: 1,
        autowrapMode: mode,
        wrapWidthPx: 70,
      });
      const rows = entry!.layout.lines.map((line) => line.text);
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.join('')).toBe('Hello,  World! Again');
    }
  );
  it('wraps a long line into multiple rows only when wrap_mode is BOUNDARY(1)', () => {
    const longLine = 'a repeated word wrap word wrap word wrap word wrap';
    const unwrapped = shapeTextEditLines([longLine], {
      fontSizePx: 16,
      fontMetrics: OPEN_SANS_FONT_METRICS,
      wrapMode: 0,
      autowrapMode: 3,
      wrapWidthPx: 60,
    });
    const wrapped = shapeTextEditLines([longLine], {
      fontSizePx: 16,
      fontMetrics: OPEN_SANS_FONT_METRICS,
      wrapMode: 1,
      autowrapMode: 3,
      wrapWidthPx: 60,
    });
    expect(unwrapped[0]!.layout.lines.length).toBe(1);
    expect(wrapped[0]!.layout.lines.length).toBeGreaterThan(1);
  });
});

describe('defineTextEditRows', () => {
  const TEXT = 'some words that wrap\nand a second line';
  const theme = nativeTheme(1);
  const rowsAt = (widthPx: number | undefined, props: Partial<TextEditProperties> = {}) =>
    defineTextEditRows(() => undefined)(node({ text: TEXT, wrapMode: 1, ...props }), widthPx, theme);
  const rowCount = ({ lineLayouts }: ReturnType<typeof rowsAt>) =>
    lineLayouts.reduce((count, { layout }) => count + layout.lines.length, 0);

  it('gives each line of the buffer one row where no pass gave a width', () => {
    expect(rowCount(rowsAt(undefined))).toBe(2);
  });

  it('wraps at the width, and gives each line its first row', () => {
    const rows = rowsAt(80);
    expect(rowCount(rows)).toBeGreaterThan(2);
    expect(rows.lineLayouts[1]!.startRow).toBe(rows.lineLayouts[0]!.layout.lines.length);
  });

  it('wraps no buffer that has wrap_mode off', () => {
    expect(rowCount(rowsAt(80, { wrapMode: 0 }))).toBe(2);
  });

  it('puts the tab stops at the tab size of the class', () => {
    const widthAt = (tabSize: number) => {
      const n = node({ text: 'a\tb' });
      return defineTextEditRows(() => tabSize)(n, undefined, theme).lineLayouts[0]!.layout.widthPx;
    };
    expect(widthAt(8)).toBeGreaterThan(widthAt(4));
  });
});

describe('textEditShape', () => {
  const shape = (props: Partial<TextEditProperties> = {}, tabSize?: number) =>
    textEditShape(node(props), tabSize);

  it('takes the font size of the node over that of the theme', () => {
    expect(shape().fontSizePx).toBe(16);
    expect(shape({ themeOverrideFontSizes: { font_size: 30 } }).fontSizePx).toBe(30);
  });

  it('spaces the tab stops by the tab size', () => {
    const [stopPx] = shape({}, 4).tabStopsPx!;
    expect(shape({}, 8).tabStopsPx).toEqual([stopPx! * 2]);
  });

  it('keeps the control characters that draw_control_chars shows', () => {
    expect(shape({ drawControlChars: true }).preserveControl).toBe(true);
    expect(shape().preserveControl).toBeFalsy();
  });
});

describe('textEditMinimumSize with fit_content (text_edit.cpp:8601-8614)', () => {
  const STYLE_MIN = TEXT_EDIT_BOXES.normal!.contentMargin;
  const STYLE_MIN_X = STYLE_MIN.left + STYLE_MIN.right;
  const STYLE_MIN_Y = STYLE_MIN.top + STYLE_MIN.bottom;
  const ROW_HEIGHT_PX = textEditRowHeightPx([], OPEN_SANS_FONT_METRICS, 16, THEME.separation);

  function fitWidth(props: Partial<TextEditProperties>): number {
    return textEditMinimumSize(node({ fitContentWidth: true, ...props }), ctx()).x - STYLE_MIN_X;
  }

  function fitHeight(text: string): number {
    return textEditMinimumSize(node({ text, fitContentHeight: true }), ctx()).y - STYLE_MIN_Y;
  }

  it('sums every row into the height', () => {
    expect(fitHeight('a\nbb')).toBe(2 * ROW_HEIGHT_PX);
  });

  it('takes the widest row into the width, plus the bare +10 pad', () => {
    expect(fitWidth({ text: 'a\nbb' })).toBe(fitWidth({ text: 'bb' }));
    expect(fitWidth({ text: '' })).toBe(10);
  });

  it('adds the gutter band width into the width', () => {
    const props: TextEditProperties = controlProps({
      name: 'T',
      textDirection: 0,
      language: '',
      structuredTextBidiOverride: 0,
      structuredTextBidiOverrideOptions: [],
      text: 'a',
      fitContentWidth: true,
    });
    const rows = defineTextEditRows(() => undefined);
    const withoutGutter = textEditMinimumSizeWith(node(props), ctx(), rows, () => 0).x;
    expect(textEditMinimumSizeWith(node(props), ctx(), rows, () => 5).x).toBe(withoutGutter + 5);
  });

  it('adds minimap_width into the width only when draw_minimap is set', () => {
    const withoutMinimap = fitWidth({ text: 'a', minimapWidth: 50 });
    expect(fitWidth({ text: 'a', minimapWidth: 50, minimapDraw: true })).toBe(withoutMinimap + 50);
  });

  it('floors the height at one row for an entirely empty buffer', () => {
    expect(fitHeight('')).toBe(ROW_HEIGHT_PX);
  });

  it('sizes an empty buffer by its placeholder rows and width (text_edit.cpp:8602,8608)', () => {
    const placeholderProps = { text: '', placeholderText: 'a\nbb' };
    expect(fitWidth(placeholderProps)).toBe(fitWidth({ text: 'bb' }));
    expect(
      textEditMinimumSize(node({ ...placeholderProps, fitContentHeight: true }), ctx()).y - STYLE_MIN_Y
    ).toBe(2 * ROW_HEIGHT_PX);
  });

  it('ignores the placeholder once the buffer holds text', () => {
    expect(fitWidth({ text: 'a', placeholderText: 'a much longer placeholder' })).toBe(
      fitWidth({ text: 'a' })
    );
  });
});

describe('textEditDrawnLines', () => {
  it('splits a buffer into its lines', () => {
    expect(textEditDrawnLines('a\nb', undefined)).toEqual({ lines: ['a', 'b'], isPlaceholder: false });
  });

  it('shows the placeholder as one paragraph while the buffer is empty (text_edit.cpp:3377-3379)', () => {
    expect(textEditDrawnLines('', 'a\nb')).toEqual({
      lines: ['a\nb'],
      isPlaceholder: true,
    });
  });

  it('treats an unset text as empty', () => {
    expect(textEditDrawnLines(undefined, 'x').isPlaceholder).toBe(true);
  });

  it('keeps a buffer of one newline as real text, since it holds two lines', () => {
    expect(textEditDrawnLines('\n', 'x').isPlaceholder).toBe(false);
  });
});

describe('shapeTextEditLines — placeholder', () => {
  const OPTIONS = { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS };

  it('breaks a placeholder paragraph at its newline into rows of the one entry', () => {
    const [entry] = shapeTextEditLines(['a\nb'], { ...OPTIONS, placeholder: true });
    expect(entry!.layout.lines).toHaveLength(2);
  });

  it('drops the structured-text override, which Godot never applies to a placeholder (text_edit.cpp:3348-3351)', () => {
    const bidi = controlBidiOptions(
      {
        textDirection: 0,
        language: '',
        structuredTextBidiOverride: StructuredTextParser.STRUCTURED_TEXT_FILE,
        structuredTextBidiOverrideOptions: [],
      },
      { rtl: false, locale: 'en' }
    );
    const text = 'שלום/world';
    const shaped = (placeholder: boolean) =>
      visualChars(shapeTextEditLines([text], { ...OPTIONS, bidi, placeholder })[0]!.layout.lines[0]!);
    expect(shaped(true)).toBe(
      visualChars(shapeTextEditLines([text], { ...OPTIONS, placeholder: true })[0]!.layout.lines[0]!)
    );
    expect(shaped(false)).not.toBe(shaped(true));
  });
});

describe('textEditMinimumSize', () => {
  it('is exactly the active stylebox minimum size when neither fit_content flag is set', () => {
    const n = node({ text: 'hello world this is a long line' });
    const v = textEditMinimumSize(n, ctx());
    const styleMin = TEXT_EDIT_BOXES.normal!.contentMargin;
    expect(v).toEqual({ x: styleMin.left + styleMin.right, y: styleMin.top + styleMin.bottom });
  });
  it('grows with fit_content_height on the first pass (no tentativeRect) using the unwrapped height', () => {
    const n = node({ text: 'a\nb\nc', fitContentHeight: true });
    const v = textEditMinimumSize(n, ctx());
    const styleMin = TEXT_EDIT_BOXES.normal!.contentMargin;
    expect(v.y).toBeGreaterThan(styleMin.top + styleMin.bottom);
  });
  it('floors the read_only stylebox, not the normal one, when editable is false', () => {
    const n = node({ editable: false });
    const v = textEditMinimumSize(n, ctx());
    const styleMin = TEXT_EDIT_BOXES.read_only!.contentMargin;
    expect(v).toEqual({ x: styleMin.left + styleMin.right, y: styleMin.top + styleMin.bottom });
  });
});

describe('layoutTextEditDrawBand', () => {
  // text_edit.cpp:938,941-944.
  it('begins after the left content margin plus the gutter band, ends before the right margin', () => {
    const box = TEXT_EDIT_BOXES.normal!;
    const band = layoutTextEditDrawBand(300, box, 22, 80, false, 24);
    expect(band.xMarginBeginPx).toBe(Math.ceil(box.contentMargin.left) + 22);
    expect(band.xMarginEndPx).toBe(300 - Math.floor(box.contentMargin.right));
  });
  it('narrows the right edge further when draw_minimap is true', () => {
    const box = TEXT_EDIT_BOXES.normal!;
    const withoutMinimap = layoutTextEditDrawBand(300, box, 0, 80, false, 24).xMarginEndPx;
    const withMinimap = layoutTextEditDrawBand(300, box, 0, 80, true, 24).xMarginEndPx;
    expect(withMinimap).toBe(withoutMinimap - 80);
  });
});

describe('textEditTabStopsPx (text_edit.cpp:349-351)', () => {
  // Space glyph advance at size 16 (openSansMetrics.ts's own 532 design
  // units, unitsPerEm 2048): 532*16/2048 = 4.15625px.
  it('one repeating stop, tab_size widths of the space glyph', () => {
    expect(textEditTabStopsPx(4, OPEN_SANS_FONT_METRICS, 16)).toEqual([16.625]);
  });
  it('undefined tab_size falls back to the class default of 4 (text_edit.h:197)', () => {
    expect(textEditTabStopsPx(undefined, OPEN_SANS_FONT_METRICS, 16)).toEqual([16.625]);
  });
  it('tab_size <= 0 disables tab alignment entirely (no stops)', () => {
    expect(textEditTabStopsPx(0, OPEN_SANS_FONT_METRICS, 16)).toEqual([]);
  });
  it('widens the stop by the face embolden, as get_char_size reports the space of a FontVariation', () => {
    // 4.15625 + 1.2 * 16 / 64 = 4.45625, times 4.
    expect(textEditTabStopsPx(4, withVariation(OPEN_SANS_FONT_METRICS, { embolden: 1.2 }), 16)).toEqual([
      17.825,
    ]);
  });
  it('rounds the space to a whole pixel above 20 px, as get_char_size does', () => {
    // `get_char_size(' ', 32).x` is 8 in Godot 4.6.3.
    expect(textEditTabStopsPx(4, OPEN_SANS_FONT_METRICS, 32)).toEqual([32]);
  });
  it('floors the derived stop at 1px', () => {
    expect(textEditTabStopsPx(1, OPEN_SANS_FONT_METRICS, 1)).toEqual([1]);
  });
});

describe('textEditRowOriginXPx (text_edit.cpp:1490-1494)', () => {
  it('is the band start under LTR, whatever the row measures', () => {
    expect(textEditRowOriginXPx(26, 300, 120, false)).toBe(26);
  });

  it("mirrors the band start about the control under RTL, by the ROW's own width", () => {
    // `char_margin = size.width - char_margin - TS->shaped_text_get_size(rid).x
    // - wrap_indent` (:1490-1491), with `wrap_indent` 0. 300 - 26 - 120 = 154.
    expect(textEditRowOriginXPx(26, 300, 120, true)).toBe(154);
  });

  it('adds the wrap indent under LTR and subtracts it under RTL (text_edit.cpp:1490-1494)', () => {
    expect(textEditRowOriginXPx(26, 300, 120, false, 18)).toBe(44);
    expect(textEditRowOriginXPx(26, 300, 120, true, 18)).toBe(136);
  });

  it('truncates to a whole pixel, as `int char_margin` does (text_edit.cpp:1374,1491-1493)', () => {
    expect(textEditRowOriginXPx(26, 300, 120, false, 16.625)).toBe(42);
    expect(textEditRowOriginXPx(26, 300, 120, true, 16.625)).toBe(137);
    expect(textEditRowOriginXPx(26, 300.5, 120, true)).toBe(154);
  });

  it('measures the row at its CEILED shaped size, as shaped_text_get_size does (edge case)', () => {
    expect(textEditRowOriginXPx(26, 300, 119.25, true)).toBe(154);
  });
});

describe('textEditCurrentLineXPx (text_edit.cpp:1404-1409)', () => {
  it('starts at the control origin under LTR', () => {
    expect(textEditCurrentLineXPx(280, 300, false)).toBe(0);
  });

  it('ends at the control edge under RTL, keeping the band width', () => {
    // `Rect2(size.width - xmargin_end, ofs_y, xmargin_end, row_height)` (:1406).
    expect(textEditCurrentLineXPx(280, 300, true)).toBe(20);
  });
});

describe('textEditRowBaselinePx (text_edit.cpp:1376,1631)', () => {
  it('stands a whole ascent below the top of the row', () => {
    expect(textEditRowBaselinePx(8, 17)).toBe(25);
  });

  it('drops the fraction of the ascent, as an int holds the baseline', () => {
    expect(textEditRowBaselinePx(8, 12.75)).toBe(20);
  });

  it('truncates towards zero above the item', () => {
    expect(textEditRowBaselinePx(-20, 12.75)).toBe(-7);
  });
});

describe('textEditColorRunLine', () => {
  it('stands on the whole baseline of its row, and keeps the descent', () => {
    const row = { ascentPx: 12.75, descentPx: 2.25 };
    expect(textEditColorRunLine({ glyphs: [], color: { r: 1, g: 1, b: 1, a: 1 } }, row, 8)).toMatchObject({
      ascentPx: 12,
      descentPx: 2.25,
    });
  });
});

/**
 * Where a drawn row starts down the control (`text_edit.cpp:1376-1378,1626,1631`): the band top,
 * then the text top `(row_height - text_height) / 2` lower, then the baseline one ascent lower.
 * At scale 1, TextEdit's `normal` (`default_theme.cpp:453`) has content margins of 4 (`:57-60,54`)
 * and `line_spacing` is 4 (`:479`), so row 0's band starts 6px down and its text 8px down.
 */
describe('textEditRowBandTopPx / textEditRowTextTopPx (text_edit.cpp:1376-1378,1626)', () => {
  it("puts row 0's band at the top margin plus half the line spacing", () => {
    expect(textEditRowBandTopPx(0, 20, 4, 4)).toBe(6);
  });

  it('steps each further row by the full row height', () => {
    expect(textEditRowBandTopPx(2, 20, 4, 4)).toBe(46);
  });

  it('truncates the top margin and half the line spacing, as `int ofs_y` does (text_edit.cpp:1376-1378)', () => {
    expect(textEditRowBandTopPx(10, 27, 0.99999, 5)).toBe(272);
  });

  it('truncates the centred text top, as `int ofs_y` does (text_edit.cpp:1626)', () => {
    expect(textEditRowTextTopPx(6, 20, 15)).toBe(8);
  });

  it('centres the text box inside its own band', () => {
    // row_height 20, text_height 16 -> 2px above and below.
    expect(textEditRowTextTopPx(6, 20, 16)).toBe(8);
  });
});

/**
 * `caret_draw_when_editable_disabled` (`text_edit.cpp:945-947`) restores the caret that an
 * unfocused frame, the only kind a `.tscn` makes, clears (`:926-927`). The "normal caret" arm
 * (`:1858-1877`) draws `caret_width` (1, `default_theme.cpp:481`) at `xmargin_beg` for caret 0,
 * over the row's text box (`-ascent`, ascent + descent tall).
 */
describe('textEditCaretRect (text_edit.cpp:926-927,945-947,1858-1877)', () => {
  it('draws nothing while the node is editable — an unfocused caret is cleared at :926', () => {
    expect(textEditCaretRect(true, true, 12, 6, 20, 16, 1)).toBeNull();
  });

  it('draws nothing when editable is false but the flag is off (:945-947)', () => {
    expect(textEditCaretRect(false, false, 12, 6, 20, 16, 1)).toBeNull();
  });

  it("draws a caret_width bar over the row's own text box when both hold", () => {
    expect(textEditCaretRect(false, true, 12, 6, 20, 16, 1)).toEqual({ x: 12, y: 8, w: 1, h: 16 });
  });

  it('widens with the caret_width theme constant', () => {
    expect(textEditCaretRect(false, true, 12, 6, 20, 16, 3)?.w).toBe(3);
  });
});

/**
 * The draw half of `indent_wrapped_lines` (`text_edit.cpp:1360-1364,1488-1494,4107-4131`). Each row
 * past `first_indent_line` starts `indent_ofs = MIN(get_indent_offset(line), wrap_at_column * 0.6)`
 * (`:1363`) further in: the shaped leading run over `line_length - 1` (`:190-217`). `textLayout.test.ts`
 * covers the `BREAK_TRIM_INDENT` half (`:285-287`).
 */
describe('textEditWrapIndentPx (text_edit.cpp:190-217,1363)', () => {
  const ROW = {
    paragraphIndex: 0,
    ascentPx: 15,
    descentPx: 5,
    text: '    ab',
    widthPx: 0,
    glyphs: [
      { char: ' ', x: 0, advance: 5, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      { char: ' ', x: 5, advance: 5, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      { char: ' ', x: 10, advance: 5, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      { char: ' ', x: 15, advance: 5, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      { char: 'a', x: 20, advance: 9, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      { char: 'b', x: 29, advance: 9, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
    ],
  };

  it('measures the leading whitespace run and nothing after it', () => {
    expect(textEditWrapIndentPx(ROW, '    ab', 1000)).toBe(20);
  });

  it('is zero for a line with no leading whitespace', () => {
    expect(textEditWrapIndentPx(ROW, 'ab', 1000)).toBe(0);
  });

  it('stops one character short, so an all-whitespace line never counts its last', () => {
    expect(textEditWrapIndentPx(ROW, '    ', 1000)).toBe(15);
  });

  it('caps at 0.6 of the wrap width', () => {
    expect(textEditWrapIndentPx(ROW, '    ab', 20)).toBe(12);
  });

  it('counts a tab exactly as it was shaped, not as a tab-size multiple', () => {
    const tabbed = {
      text: '\tab',
      widthPx: 0,
      glyphs: [
        { char: '\t', x: 0, advance: 32, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
        { char: 'a', x: 32, advance: 9, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
        { char: 'b', x: 41, advance: 9, glyph: null, fontMetrics: OPEN_SANS_FONT_METRICS, fontSizePx: 16 },
      ],
      paragraphIndex: 0,
      ascentPx: 15,
      descentPx: 5,
    };
    expect(textEditWrapIndentPx(tabbed, '\tab', 1000)).toBe(32);
  });
});

/**
 * `_get_wrapped_indent_level`'s `r_first_wrap` (`text_edit.cpp:4107-4131`): how many wrap ranges the
 * leading whitespace spans. Rows at or before it take no indent, and later rows take `indent_ofs` (`:1488`).
 */
describe('textEditFirstIndentRow (text_edit.cpp:4107-4131)', () => {
  it('is row 0 whenever the indent ends inside the first row', () => {
    expect(textEditFirstIndentRow('    alpha bravo', [0, 10])).toBe(0);
  });

  it('is zero for a line with no indent at all', () => {
    expect(textEditFirstIndentRow('alpha bravo', [0, 6])).toBe(0);
  });

  it('advances once per wrap range the whitespace run crosses', () => {
    // Eight leading spaces broken after the fourth: the run is still going
    // when row 1 starts, so the first row that may take the indent is row 2.
    expect(textEditFirstIndentRow('        alpha', [0, 4])).toBe(1);
  });
});

describe('shapeTextEditLines — direction, language and structured override (text_edit.cpp:3394-3401)', () => {
  /** Each buffer line's glyph characters, left to right. */
  function visual(lines: string[], props: Partial<TextEditProperties>, rtl = false): string[] {
    const bidi = controlBidiOptions({ textDirection: 0, language: '', ...props }, { rtl, locale: '' });
    return shapeTextEditLines(lines, { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS, bidi }).map(
      ({ layout }) => visualChars(layout.lines[0]!)
    );
  }

  it('reorders each line of an RTL paragraph on its own', () => {
    expect(visual(['Hello!', 'abc?'], { textDirection: 2 })).toEqual(['!Hello', '?abc']);
  });

  it('shapes an INHERITED paragraph at the layout direction', () => {
    expect(visual(['Hello!'], { textDirection: 3 }, true)).toEqual(['!Hello']);
  });

  it('lets each AUTO line infer its own direction', () => {
    expect(visual(['Hello!', 'שלום!'], { textDirection: 0 })).toEqual(['Hello!', '!םולש']);
  });

  it('runs the structured parser on each line on its own (text_edit.cpp:297-324)', () => {
    const file = { textDirection: 2, structuredTextBidiOverride: 2 };
    expect(visual(['שלום/abc', 'a/שלום'], file)).toEqual(['םולש/abc', 'a/םולש']);
  });
});

describe('textEditDrawnGlyphs', () => {
  // Three 10 px glyphs at pen x 0, 10 and 20.
  const glyphs = [0, 10, 20].map((x) => ({ x, advance: 10 })) as GlyphPlacement[];

  it('draws every glyph whose advance box lies between the margins (text_edit.cpp:1724)', () => {
    expect(textEditDrawnGlyphs(glyphs, 4, 4, 34)).toEqual([true, true, true]);
  });

  it('drops a glyph that crosses the end margin whole, and stops the walk (:1736-1738)', () => {
    expect(textEditDrawnGlyphs(glyphs, 4, 4, 33)).toEqual([true, true, false]);
  });

  it('keeps a glyph that ends on the end margin, then stops the walk', () => {
    expect(textEditDrawnGlyphs(glyphs, 4, 4, 24)).toEqual([true, true]);
  });

  it('drops a glyph that starts before the begin margin and keeps walking', () => {
    expect(textEditDrawnGlyphs(glyphs, -5, 0, 100)).toEqual([false, true, true]);
  });
});

describe('textEditRowColorRuns — culled glyphs', () => {
  const glyphs = [0, 10, 20].map((x) => ({ x, advance: 10, char: 'a' })) as GlyphPlacement[];
  const colour = { r: 1, g: 1, b: 1, a: 1 };

  it('omits a glyph the cull dropped and keeps the others at their own index', () => {
    const [run] = textEditRowColorRuns(glyphs, 0, undefined, colour, [true, false, true]);
    expect(run!.glyphs.map((glyph) => glyph.x)).toEqual([0, 20]);
  });

  it('still yields one empty run when every glyph is dropped, so the row keeps its TextRun', () => {
    expect(textEditRowColorRuns(glyphs, 0, undefined, colour, [false, false, false])).toEqual([
      { glyphs: [], color: colour },
    ]);
  });
});

describe('textEditRowColorRuns — a decomposed character (text_edit.cpp:1674)', () => {
  const red = { r: 1, g: 0, b: 0, a: 1 };
  const blue = { r: 0, g: 0, b: 1, a: 1 };

  it('colours the glyph after a base and its mark by its own character', () => {
    const glyphs = [
      { x: 0, advance: 10, char: 'A', sourceIndex: 0 },
      { x: 10, advance: 0, char: '̈', sourceIndex: 0 },
      { x: 10, advance: 10, char: 'b', sourceIndex: 1 },
    ] as GlyphPlacement[];
    const spans = [
      { startIndex: 0, endIndex: 1, color: red },
      { startIndex: 1, endIndex: 2, color: blue },
    ];

    const runs = textEditRowColorRuns(glyphs, 0, spans, red);

    expect(runs.map(({ glyphs: run, color }) => [run.map((glyph) => glyph.char).join(''), color])).toEqual([
      ['Ä', red],
      ['b', blue],
    ]);
  });
});

describe('textEditCapSpanAlpha (text_edit.cpp:1666-1668)', () => {
  const span = (a: number) => ({ startIndex: 0, endIndex: 1, color: { r: 1, g: 0, b: 0, a } });

  it('lowers an alpha above the cap to it', () => {
    expect(textEditCapSpanAlpha([span(1)], 0.5)[0]!.color.a).toBe(0.5);
  });

  it('keeps an alpha already below the cap', () => {
    expect(textEditCapSpanAlpha([span(0.25)], 0.5)[0]!.color.a).toBe(0.25);
  });
});
