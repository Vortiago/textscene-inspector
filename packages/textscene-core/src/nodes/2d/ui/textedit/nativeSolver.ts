/**
 * TextEdit's native (WebGL canvas) rect solver: `get_minimum_size` (`scene/gui/text_edit.cpp:3491-3500`)
 * over `content_size_cache` (`:8587-8656`), with the shaping, row geometry and theme `Component.tsx`
 * paints with. CodeEdit calls these with its gutter width added. Scroll is inert: no `.tscn` moves caret
 * 0 from (0, 0), so the first draw's `adjust_viewport_to_caret()` (`:904-909`) snaps both scrolls back.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import type { MinimumSizeFn, SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { defineShare, defineWidthShare, type WidthShare } from '../../../../r3f/controls/native/solveHandoff';
import type { ShareNode, SolveNode } from '../../../../r3f/controls/native/solveTree';
import { measuredRect } from '../../../../r3f/controls/native/measuredRect';
import {
  getFontTabStopsPx,
  getFontChainHeightPx,
  type FontMetrics,
} from '../../../../r3f/controls/native/text/fontMetrics';
import { resolveNodeFontMetrics } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import {
  controlBidiOptions,
  type TextBidiOptions,
} from '../../../../r3f/controls/native/text/textBidiOptions';
import {
  clampAutowrapMode,
  shapeParagraphs,
  shapedTextSizeWidthPx,
  wrapParagraphs,
  type GlyphPlacement,
  type ShapedParagraphs,
  type TextLayoutResult,
  type TextLineLayout,
} from '../../../../r3f/controls/native/text/textLayout';
import { shapedLineHeightPx, type LineExtentPx } from '../../../../r3f/controls/native/text/lineExtent';
import {
  resolveTextTheme,
  type ResolvedTextTheme,
  type TextThemeKeys,
} from '../../../../r3f/controls/native/textTheme';
import { contentMarginSize, type StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { CodeHighlighterColorSpan } from '../../../../resources/styles/codehighlighter/highlight';
import type { TextEditProperties } from './types';
import type { Vector2 } from '../../../../godot/math/vector';
import { rgbaEquals, type Rgba } from '../../../../godot/math/math';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import {
  TEXT_EDIT_CONTENT_WIDTH_PAD_PX,
  TEXT_EDIT_DEFAULT_TAB_SIZE,
  TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX,
} from '../../../../godot/scene/textEdit';

/** `SceneStringName(font)` = `"font"`, which the default theme registers under TextEdit and CodeEdit. */
export const TEXT_EDIT_THEME_FONT_KEY = 'font';

/** `line_spacing`, the gap each row adds under its text (`text_edit.cpp:4104`). */
export function textEditLineSpacingPx(n: ShareNode): number {
  return requiredThemeItem(n.constants, 'line_spacing');
}

/** `wrap_offset`, the width `_update_wrap_at_column` keeps clear at the end of a row (`text_edit.cpp:8545`). */
export function textEditWrapOffsetPx(n: SolveNode): number {
  return requiredThemeItem(n.constants, 'wrap_offset');
}

/**
 * `text_edit.cpp:4103`: `MAX(text.get_line_height() + theme_cache.line_spacing, 1)`, where
 * `get_line_height` is the tallest line (`:136-147`). A line's `l.height` is the larger of
 * `font->get_height`, the tallest face of the **Fallback chain**, and each of its rows (`:364-366`).
 */
export function textEditRowHeightPx(
  lineLayouts: readonly TextEditLineLayout[],
  fontMetrics: FontMetrics,
  fontSizePx: number,
  themeLineSpacingPx: number
): number {
  let tallestPx = Math.trunc(getFontChainHeightPx(fontMetrics, fontSizePx));
  for (const { layout } of lineLayouts) {
    for (const row of layout.lines) tallestPx = Math.max(tallestPx, shapedLineHeightPx(row));
  }
  return Math.max(tallestPx + themeLineSpacingPx, 1);
}

/**
 * {@link textEditRowHeightPx} over the buffer shaped without wrapping. CodeEdit sizes its gutters from
 * it on `NOTIFICATION_THEME_CHANGED` (`code_edit.cpp:56-60`), and the gutters then set the wrap width.
 */
export function textEditUnwrappedRowHeightPx(
  lines: readonly string[],
  shape: Omit<TextEditShapeOptions, 'wrapMode' | 'wrapWidthPx'>,
  themeLineSpacingPx: number
): number {
  const lineLayouts = shapeTextEditLines(lines, { ...shape, wrapMode: 0 });
  return textEditRowHeightPx(lineLayouts, shape.fontMetrics, shape.fontSizePx, themeLineSpacingPx);
}

/** `TextEdit::get_draw_mode`'s stylebox axis: the theme item name of the box. */
type TextEditStyleState = 'normal' | 'read_only';

/** `editable ?? true` (TextEdit's own default, `text_edit.h`), collapsed to which stylebox key it selects. */
export function resolveTextEditStyleState(editable: boolean | undefined): TextEditStyleState {
  return editable === false ? 'read_only' : 'normal';
}

/** The text states `NOTIFICATION_DRAW` picks a colour for: the placeholder wins over `editable` (`text_edit.cpp:1346-1352`). */
type TextEditTextState = TextEditStyleState | 'placeholder';

const TEXT_EDIT_THEME_KEYS: Record<TextEditTextState, TextThemeKeys> = {
  normal: { sizeKey: 'font_size', colorKey: 'font_color' },
  read_only: { sizeKey: 'font_size', colorKey: 'font_readonly_color' },
  placeholder: { sizeKey: 'font_size', colorKey: 'font_placeholder_color' },
};

/** This node's theme font size and colour for `state`: its overrides, else the ancestor Theme chain, else the default theme table. CodeEdit shares it. */
export function textEditTextTheme(
  n: ShareNode,
  props: TextEditProperties,
  state: TextEditTextState
): ResolvedTextTheme {
  return resolveTextTheme(n, props, TEXT_EDIT_THEME_KEYS[state]);
}

/**
 * `_using_placeholder` (`text_edit.cpp:3377-3379`): a buffer of one empty line draws `placeholder_text` in its
 * place, as one paragraph that breaks at its own newlines. A buffer of `\n` holds two lines and is real text.
 */
export function textEditDrawnLines(
  text: string | undefined,
  placeholderText: string | undefined
): { lines: string[]; isPlaceholder: boolean } {
  if (!text) return { lines: [placeholderText ?? ''], isPlaceholder: true };
  return { lines: text.split('\n'), isPlaceholder: false };
}

/** A single buffer line's already-shaped rows plus its own start row index within the whole TextEdit. */
export interface TextEditLineLayout {
  layout: TextLayoutResult;
  startRow: number;
}

/** What each buffer line shapes with, beyond its text. */
export interface TextEditShapeOptions {
  fontSizePx: number;
  fontMetrics: FontMetrics;
  /** `LineWrappingMode`. Only `LINE_WRAPPING_BOUNDARY` (1) wraps. */
  wrapMode?: number;
  autowrapMode?: number;
  wrapWidthPx?: number;
  tabStopsPx?: number[];
  /** `draw_control_chars`. */
  preserveControl?: boolean;
  /** `indent_wrapped_lines`: adds `BREAK_TRIM_INDENT` (`text_edit.cpp:285-287`). */
  indentWrappedLines?: boolean;
  /** Every line's direction, language and override ranges (`text_edit.cpp:3394-3401`). */
  bidi?: TextBidiOptions;
  /**
   * Shapes `lines` as the placeholder paragraph. Its override is dropped: `_update_placeholder` sets
   * `placeholder_bidi_override` only when it is empty (`text_edit.cpp:3349-3351`), so none applies.
   */
  placeholder?: boolean;
}

/**
 * Shapes each buffer line on its own, as each `TextEdit::Text` `Line` owns a `TextParagraph`, so an
 * AUTO line infers its own direction and the structured parser runs per line (`text_edit.cpp:297-324`).
 * Only `LINE_WRAPPING_BOUNDARY` wraps (`_update_wrap_at_column`, `:8536-8586`). `indentWrappedLines`
 * narrows each row past the leading whitespace. {@link textEditWrapIndentPx} is the matching draw-side step-in.
 */
export function shapeTextEditLines(
  lines: readonly string[],
  options: TextEditShapeOptions
): TextEditLineLayout[] {
  return wrapTextEditLines(shapeTextEditParagraphs(lines, options), options);
}

type TextEditWrapOptionName = 'wrapMode' | 'autowrapMode' | 'wrapWidthPx' | 'indentWrappedLines';

/** Shapes each of `lines` once, for `wrapTextEditLines` to wrap at each width. */
function shapeTextEditParagraphs(
  lines: readonly string[],
  options: Omit<TextEditShapeOptions, TextEditWrapOptionName>
): ShapedParagraphs[] {
  const { fontSizePx, fontMetrics, tabStopsPx, preserveControl, bidi, placeholder } = options;
  const lineBidi = placeholder ? { ...bidi, bidiOverride: undefined } : bidi;
  return lines.map((line) =>
    shapeParagraphs(line, { fontSizePx, fontMetrics, tabStopsPx, preserveControl, ...lineBidi })
  );
}

function wrapTextEditLines(
  paragraphs: readonly ShapedParagraphs[],
  options: Pick<TextEditShapeOptions, TextEditWrapOptionName>
): TextEditLineLayout[] {
  const { wrapMode, wrapWidthPx = 0, indentWrappedLines } = options;
  const autowrapMode =
    wrapMode === 1
      ? clampAutowrapMode(options.autowrapMode, AutowrapMode.AUTOWRAP_WORD_SMART)
      : AutowrapMode.AUTOWRAP_OFF;
  let row = 0;
  return paragraphs.map((paragraph) => {
    const layout = wrapParagraphs(paragraph, {
      boxWidthPx: wrapWidthPx,
      autowrapMode,
      // text_edit.cpp:8550-8564
      autowrapTrimFlags: 0,
      lineSpacingPx: 0,
      trimIndent: indentWrappedLines,
    });
    const entry: TextEditLineLayout = { layout, startRow: row };
    row += layout.lines.length;
    return entry;
  });
}

/** The rows a TextEdit solves with. */
interface TextEditSolvedRows {
  lineLayouts: TextEditLineLayout[];
  rowHeightPx: number;
}

/** Declares the rows of a class at each wrap width. Only CodeEdit takes its tab size from its scene. */
export function defineTextEditRows(
  tabSizeOf: (props: TextEditProperties) => number | undefined
): WidthShare<TextEditSolvedRows> {
  const shapedBuffer = defineShare((n) => {
    const props = n.node.properties as TextEditProperties;
    const { lines, isPlaceholder } = textEditDrawnLines(props.text, props.placeholderText);
    const shape = textEditShape(n, tabSizeOf(props));
    return { ...shape, paragraphs: shapeTextEditParagraphs(lines, { ...shape, placeholder: isPlaceholder }) };
  });
  return defineWidthShare((n, wrapWidthPx, theme) => {
    const { wrapMode, autowrapMode, indentWrappedLines } = n.node.properties as TextEditProperties;
    const { paragraphs, fontMetrics, fontSizePx } = shapedBuffer(n, theme);
    const wrap = { wrapMode, autowrapMode, indentWrappedLines, wrapWidthPx };
    const lineLayouts = wrapTextEditLines(paragraphs, wrap);
    const rowHeightPx = textEditRowHeightPx(lineLayouts, fontMetrics, fontSizePx, textEditLineSpacingPx(n));
    return { lineLayouts, rowHeightPx };
  });
}

/** The font of a TextEdit, and what else shapes each line of its buffer. */
export function textEditShape(
  n: ShareNode,
  tabSize: number | undefined
): Omit<TextEditShapeOptions, TextEditWrapOptionName> {
  const props = n.node.properties as TextEditProperties;
  const { fontSizePx } = textEditTextTheme(n, props, resolveTextEditStyleState(props.editable));
  const fontMetrics = resolveNodeFontMetrics(n, TEXT_EDIT_THEME_FONT_KEY);
  return {
    fontSizePx,
    fontMetrics,
    tabStopsPx: textEditTabStopsPx(tabSize, fontMetrics, fontSizePx),
    preserveControl: props.drawControlChars,
    bidi: controlBidiOptions(props, n),
  };
}

/**
 * `_update_wrap_at_column` (`text_edit.cpp:8536-8543`): `width - style min width - gutters_width -
 * gutter_padding`, less `minimap_width` when drawn, less the vertical scroll bar's width when it
 * shows, less `wrap_offset`. `gutterBandWidthPx` is the gutter sum, never split at a
 * call site: 0 for TextEdit, `codeEditGutterBand`'s `totalWidthPx` for CodeEdit.
 */
export interface TextEditWrapInsets {
  styleMinWidthPx: number;
  gutterBandWidthPx: number;
  minimapWidthPx: number;
  drawMinimap: boolean | undefined;
  wrapOffsetPx: number;
  verticalBarWidthPx?: number;
}

export function textEditWrapWidthPx(rectWidthPx: number, insets: TextEditWrapInsets): number {
  const { styleMinWidthPx, gutterBandWidthPx, minimapWidthPx, drawMinimap, wrapOffsetPx } = insets;
  const verticalBarWidthPx = insets.verticalBarWidthPx ?? 0;
  let width = rectWidthPx - styleMinWidthPx - gutterBandWidthPx;
  if (drawMinimap) width -= minimapWidthPx;
  width -= verticalBarWidthPx;
  width -= wrapOffsetPx;
  return Math.trunc(width);
}

/** Every shaped row counted, and the widest one: `text.get_max_width()` is its ceiled width. */
export function textEditRowStats(lineLayouts: readonly TextEditLineLayout[]): {
  totalRows: number;
  widestRowPx: number;
} {
  let widestRowPx = 0;
  let totalRows = 0;
  for (const { layout } of lineLayouts) {
    totalRows += layout.lines.length;
    for (const line of layout.lines) {
      widestRowPx = Math.max(widestRowPx, shapedTextSizeWidthPx(line.widthPx));
    }
  }
  return { totalRows, widestRowPx };
}

/**
 * `_update_scrollbars`'s `content_size_cache` (`text_edit.cpp:8601-8614`) for `fit_content_*`,
 * without the `scroll_past_end_of_file` term: `(max width + gutters + minimap when
 * drawn + 10, MAX(total_rows, 1) * line_height)`. `text.get_max_width()` is the widest row's ceiled
 * `data_buf` width, here the max `shapedTextSizeWidthPx` over every shaped row.
 */
function textEditContentSize(
  lineLayouts: readonly TextEditLineLayout[],
  rowHeightPx: number,
  gutterBandWidthPx: number,
  minimapWidthPx: number,
  drawMinimap: boolean | undefined
): Vector2 {
  const { totalRows, widestRowPx } = textEditRowStats(lineLayouts);
  let totalWidth = widestRowPx + gutterBandWidthPx;
  if (drawMinimap) totalWidth += minimapWidthPx;
  return {
    x: totalWidth + TEXT_EDIT_CONTENT_WIDTH_PAD_PX,
    y: Math.max(totalRows, 1) * rowHeightPx,
  };
}

/** `Text::invalidate_cache` (`text_edit.cpp:348-352`, and `invalidate_all_lines`, `:394-398`). */
export function textEditTabStopsPx(
  tabSize: number | undefined,
  fontMetrics: FontMetrics,
  fontSizePx: number
): number[] {
  return getFontTabStopsPx(fontMetrics, tabSize ?? TEXT_EDIT_DEFAULT_TAB_SIZE, fontSizePx);
}

/**
 * `TextEdit::get_minimum_size` (`text_edit.cpp:3491-3500`): the active stylebox's minimum (`read_only`
 * when `!editable`, `:1273-1280`, unlike LineEdit's both), plus each `fit_content_*` axis, as in
 * `ms.height += content_size_cache.height`. Under BOUNDARY wrap the height depends on width, so,
 * as for Label, pass 1 shapes unwrapped and pass 2 at the resolved width.
 */
export function textEditMinimumSizeWith(
  n: SolveNode,
  ctx: SolveContext,
  rows: ReturnType<typeof defineTextEditRows>,
  gutterBandWidthOf: () => number
): Vector2 {
  const props = n.node.properties as TextEditProperties;
  const styleMin = contentMarginSize(
    requiredThemeItem(n.styleBoxes, resolveTextEditStyleState(props.editable))
  );
  if (!props.fitContentWidth && !props.fitContentHeight) return styleMin;
  // Read only past the guard: a CodeEdit band shapes the whole buffer.
  const gutterBandWidthPx = gutterBandWidthOf();
  const minimapWidthPx = props.minimapWidth ?? TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX;

  const rectWidthPx = measuredRect(n, ctx)?.w;
  const wrapWidthPx =
    rectWidthPx === undefined
      ? undefined
      : textEditWrapWidthPx(rectWidthPx, {
          styleMinWidthPx: styleMin.x,
          gutterBandWidthPx,
          minimapWidthPx,
          drawMinimap: props.minimapDraw,
          wrapOffsetPx: textEditWrapOffsetPx(n),
        });
  const { lineLayouts, rowHeightPx } = rows(n, wrapWidthPx, ctx.theme);
  const content = textEditContentSize(
    lineLayouts,
    rowHeightPx,
    gutterBandWidthPx,
    minimapWidthPx,
    props.minimapDraw
  );

  return {
    x: styleMin.x + (props.fitContentWidth ? content.x : 0),
    y: styleMin.y + (props.fitContentHeight ? content.y : 0),
  };
}

/** A plain TextEdit reads its tab size from no `.tscn` property. */
const textEditRows = defineTextEditRows(() => undefined);

export const textEditMinimumSize: MinimumSizeFn = (n, ctx) =>
  textEditMinimumSizeWith(n, ctx, textEditRows, () => 0);

interface TextEditDrawLayout {
  /** `Math.ceil(style->get_margin(SIDE_LEFT))` (`text_edit.cpp:938`), plus any gutter width/padding this caller passes in. */
  xMarginBeginPx: number;
  /** `size.width - Math.floor(style->get_margin(SIDE_RIGHT))`, minus the minimap when drawn (`:941-944`). */
  xMarginEndPx: number;
  /** This node's row pitch (`textEditRowHeightPx`). */
  rowHeightPx: number;
}

/**
 * `left_margin`/`xmargin_end` (`text_edit.cpp:938,941-944`), the row band
 * every visible line draws inside. `gutterBandWidthPx` is `gutters_width +
 * gutter_padding` combined (`textEditWrapWidthPx`).
 */
export function layoutTextEditDrawBand(
  rectWidthPx: number,
  styleBox: StyleBoxFlatData,
  gutterBandWidthPx: number,
  minimapWidthPx: number,
  drawMinimap: boolean | undefined,
  rowHeightPx: number
): TextEditDrawLayout {
  const xMarginBeginPx = Math.ceil(styleBox.contentMargin.left) + gutterBandWidthPx;
  let xMarginEndPx = rectWidthPx - Math.floor(styleBox.contentMargin.right);
  if (drawMinimap) xMarginEndPx -= minimapWidthPx;
  return { xMarginBeginPx, xMarginEndPx, rowHeightPx };
}

/** A row's band top in whole pixels: Godot's `int ofs_y`, scroll at 0 (`text_edit.cpp:1376-1380`). */
export function textEditRowBandTopPx(
  row: number,
  rowHeightPx: number,
  styleMarginTopPx: number,
  lineSpacingPx: number
): number {
  return Math.trunc(styleMarginTopPx) + row * rowHeightPx + Math.trunc(lineSpacingPx / 2);
}

/** The row's text top, centred in its band and truncated into the `int` (`text_edit.cpp:1626`). */
export function textEditRowTextTopPx(bandTopPx: number, rowHeightPx: number, textHeightPx: number): number {
  return Math.trunc(bandTopPx + (rowHeightPx - textHeightPx) / 2);
}

/** `int ofs_y` (text_edit.cpp:1631) */
export function textEditRowBaselinePx(rowTopPx: number, ascentPx: number): number {
  return Math.trunc(rowTopPx + ascentPx);
}

/**
 * The caret rect a still frame draws, or `null` (`text_edit.cpp:926-927,945-947,1858-1877`).
 * An unfocused frame clears `draw_caret` (`:926-927`), and `caret_draw_when_editable_disabled`
 * restores it while `!editable` (`:945-947`). The "normal caret" arm (`:1858-1877`) puts caret 0
 * at `xmargin_beg`, `caret_width` wide, over the row's text box (`-ascent`, ascent + descent tall).
 */
export function textEditCaretRect(
  editable: boolean,
  drawWhenEditableDisabled: boolean,
  xMarginBeginPx: number,
  bandTopPx: number,
  rowHeightPx: number,
  textHeightPx: number,
  caretWidthPx: number
): Rect2 | null {
  // `caret_type` needs a focused frame, and `overtype_mode` is runtime state, so neither arm runs.
  if (editable || !drawWhenEditableDisabled) return null;
  return {
    x: xMarginBeginPx,
    y: textEditRowTextTopPx(bandTopPx, rowHeightPx, textHeightPx),
    w: caretWidthPx,
    h: textHeightPx,
  };
}

/**
 * `Text::get_indent_offset` (`text_edit.cpp:190-217`), capped at `wrap_at_column * 0.6` like its
 * caller (`:1363`). The leading tabs and spaces count at their shaped advances, over `line_length - 1`
 * (`:196`), so an all-whitespace line skips its last character. The run lives on `row0`, since the
 * `BREAK_TRIM_INDENT` gate (`text_server.cpp:1169`) refuses a soft break inside it.
 */
export function textEditWrapIndentPx(row0: TextLineLayout, lineText: string, wrapWidthPx: number): number {
  let indentPx = 0;
  const countable = Math.min(lineText.length - 1, row0.glyphs.length);
  for (let i = 0; i < countable; i++) {
    const ch = lineText[i]!;
    if (ch !== '\t' && ch !== ' ') break;
    indentPx += row0.glyphs[i]!.advance;
  }
  return Math.min(indentPx, wrapWidthPx * 0.6);
}

/**
 * `_get_wrapped_indent_level`'s `r_first_wrap` (`text_edit.cpp:4107-4131`): how many wrap ranges
 * the leading whitespace spans. A row at or before it draws flush, and a later row steps in by
 * {@link textEditWrapIndentPx} (`:1488`).
 */
export function textEditFirstIndentRow(lineText: string, rowStartIndices: readonly number[]): number {
  let firstWrap = 0;
  const countable = lineText.length - 1;
  for (let i = 0; i < countable; i++) {
    if (firstWrap + 1 < rowStartIndices.length && i >= rowStartIndices[firstWrap + 1]!) firstWrap++;
    const ch = lineText[i]!;
    if (ch !== '\t' && ch !== ' ') break;
  }
  return firstWrap;
}

/** `int char_margin` (text_edit.cpp:1374,1490-1494) */
export function textEditRowOriginXPx(
  xMarginBeginPx: number,
  rectWidthPx: number,
  rowWidthPx: number,
  rtl: boolean,
  wrapIndentPx = 0
): number {
  if (!rtl) return Math.trunc(xMarginBeginPx + wrapIndentPx);
  return Math.trunc(rectWidthPx - xMarginBeginPx - shapedTextSizeWidthPx(rowWidthPx) - wrapIndentPx);
}

/**
 * The current-line highlight quad's own left edge (`text_edit.cpp:1404-1409`).
 * Its width is `xmargin_end` in both arms. Only the origin moves, so the band
 * runs from the control's leading edge to `xmargin_end` either way.
 */
export function textEditCurrentLineXPx(xMarginEndPx: number, rectWidthPx: number, rtl: boolean): number {
  return rtl ? rectWidthPx - xMarginEndPx : 0;
}

/**
 * Each row's start index in its buffer line, which a `CodeHighlighter` colours by character
 * (`resources/styles/codehighlighter/highlight.ts`). Glyphs carry no index, so this finds each row's
 * trimmed `.text` in the untrimmed line, forward from the previous row: a trimmed boundary space
 * cannot misplace it, and the shaper's break indices are not needed.
 */
export function textEditRowStartIndices(lineText: string, rows: readonly TextLineLayout[]): number[] {
  const starts: number[] = [];
  let searchFrom = 0;
  for (const row of rows) {
    const foundAt = lineText.indexOf(row.text, searchFrom);
    const start = foundAt >= 0 ? foundAt : searchFrom;
    starts.push(start);
    searchFrom = start + row.text.length;
  }
  return starts;
}

/**
 * A read-only TextEdit caps each highlighted colour's alpha at `font_readonly_color`'s
 * (`text_edit.cpp:1666-1668`): a colour already fainter keeps its alpha.
 */
export function textEditCapSpanAlpha(
  spans: readonly CodeHighlighterColorSpan[],
  maxAlpha: number
): CodeHighlighterColorSpan[] {
  return spans.map((span) => ({ ...span, color: { ...span.color, a: Math.min(span.color.a, maxAlpha) } }));
}

function colorAt(spans: readonly CodeHighlighterColorSpan[], index: number, fallback: Rgba): Rgba {
  for (const span of spans) {
    if (index >= span.startIndex && index < span.endIndex) return span.color;
  }
  return fallback;
}

/**
 * The buffer-line index a glyph's colour is read at: `glyphs[j].start` (`text_edit.cpp:1674`). A
 * decomposed character's marks share their base's index, so the glyph's place in the row is only
 * the fallback for a glyph with no `sourceIndex`.
 */
export function textEditGlyphLineIndex(
  glyph: GlyphPlacement,
  rowStartIndex: number,
  glyphIndex: number
): number {
  return glyph.sourceIndex ?? rowStartIndex + glyphIndex;
}

/**
 * The glyph colour at `lineIndex`: `text_edit.cpp:1674`'s `gl_color = current_color`, which also
 * tints the `tab`/`space` icons (`:1714,1718`), not a fixed `font_color`. With no highlighter
 * (`spans` undefined) it is `fallback`, as in `textEditRowColorRuns`.
 */
export function textEditGlyphColorAt(
  spans: readonly CodeHighlighterColorSpan[] | undefined,
  lineIndex: number,
  fallback: Rgba
): Rgba {
  return spans ? colorAt(spans, lineIndex, fallback) : fallback;
}

interface TextEditGlyphColorRun {
  glyphs: GlyphPlacement[];
  color: Rgba;
}

/**
 * Which glyphs of one row `NOTIFICATION_DRAW` draws (`text_edit.cpp:1724`): a glyph whose advance box
 * starts before `xmargin_beg` or ends past `xmargin_end` is dropped whole, not clipped. The walk stops
 * after the first glyph whose pen reaches `xmargin_end` (`:1736-1738`), so the array ends there and a
 * later glyph, with its tab or space icon, is not visited. `charMarginPx` is the row's pen origin.
 */
export function textEditDrawnGlyphs(
  rowGlyphs: readonly GlyphPlacement[],
  charMarginPx: number,
  xMarginBeginPx: number,
  xMarginEndPx: number
): boolean[] {
  const drawn: boolean[] = [];
  for (const glyph of rowGlyphs) {
    const startX = charMarginPx + glyph.x;
    const endX = startX + glyph.advance;
    drawn.push(startX >= xMarginBeginPx && endX <= xMarginEndPx);
    if (endX >= xMarginEndPx) break;
  }
  return drawn;
}

/**
 * Groups one wrapped row's glyphs into same-colour runs, one `<TextRun>` each. `spans` covers
 * the whole buffer line, and `rowStartIndex` is this row's offset (`textEditRowStartIndices`). A glyph
 * `isDrawn` marks false, or one past its end, is left out but keeps its index for the colour lookup.
 * No highlighter, or an empty row, yields one `fallbackColor` run, so every row renders a `<TextRun>`.
 */
export function textEditRowColorRuns(
  rowGlyphs: readonly GlyphPlacement[],
  rowStartIndex: number,
  spans: readonly CodeHighlighterColorSpan[] | undefined,
  fallbackColor: Rgba,
  isDrawn?: readonly boolean[]
): TextEditGlyphColorRun[] {
  const runs: TextEditGlyphColorRun[] = [];
  let current: TextEditGlyphColorRun | undefined;
  rowGlyphs.forEach((glyph, k) => {
    if (isDrawn && !isDrawn[k]) return;
    const color = textEditGlyphColorAt(spans, textEditGlyphLineIndex(glyph, rowStartIndex, k), fallbackColor);
    if (current && rgbaEquals(current.color, color)) {
      current.glyphs.push(glyph);
    } else {
      current = { glyphs: [glyph], color };
      runs.push(current);
    }
  });
  return runs.length > 0 ? runs : [{ glyphs: [], color: fallbackColor }];
}

/** The line of one colour run, on the baseline of its `row`, whose text top is at `rowTopPx`. */
export function textEditColorRunLine(
  run: TextEditGlyphColorRun,
  row: LineExtentPx,
  rowTopPx: number
): TextLineLayout {
  const first = run.glyphs[0];
  const last = run.glyphs[run.glyphs.length - 1];
  const widthPx = first && last ? last.x + last.advance - first.x : 0;
  return {
    text: run.glyphs.map((glyph) => glyph.char).join(''),
    glyphs: run.glyphs,
    widthPx,
    paragraphIndex: 0,
    ascentPx: textEditRowBaselinePx(rowTopPx, row.ascentPx) - rowTopPx,
    descentPx: row.descentPx,
  };
}
