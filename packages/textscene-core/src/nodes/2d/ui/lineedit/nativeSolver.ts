/**
 * LineEdit's native rect solver, `LineEdit::get_minimum_size` (`scene/gui/line_edit.cpp:2443-2477`),
 * plus the theme keys LineEdit reads. Pure per-node math: `Component.tsx` paints with the `normal` or
 * `read_only` StyleBox of the draw state.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { maxOf, minOf } from '../../../../godot/math/extremes.js';
import { cMax } from '../../../../godot/math/math';
import type {
  MinimumSizeFn,
  SolveContext,
  TextureSlotRequest,
  TextureSlotsFn,
} from '../../../../r3f/controls/native/solverRegistry';
import { themedSlotRequest } from '../../../../r3f/controls/native/solverRegistry';
import { defineShare } from '../../../../r3f/controls/native/solveHandoff';
import type { ShareNode, SolveNode, ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import { getFontChainHeightPx, type FontMetrics } from '../../../../r3f/controls/native/text/fontMetrics';
import {
  controlBidiOptions,
  type TextBidiOptions,
} from '../../../../r3f/controls/native/text/textBidiOptions';
import { resolveNodeFontMetrics } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import {
  shapedTextSizeWidthPx,
  type GlyphPlacement,
  type TextLayoutResult,
  type TextLineLayout,
} from '../../../../r3f/controls/native/text/textLayout';
import {
  resolveTextTheme,
  type ResolvedTextTheme,
  type TextThemeKeys,
} from '../../../../r3f/controls/native/textTheme';
import { contentMarginSize, type StyleBoxFlatData } from '../../../../r3f/controls/native/styleBoxFlat';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { TscnNode } from '../../../../parser/types';
import { lineEditDisplayText } from './displayText';
import { themedIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import { LINE_EDIT_CLEAR_ICON_NATURAL_SIZE } from './icons';
import type { LineEditProperties } from './types';
import { type Vector2, VECTOR2_ZERO } from '../../../../godot/math/vector';
import { doubleToInt32 } from '../../../../godot/variant/cInteger';
import { fittedIconMinimumSize, hasFittedIcon } from './fitIconMinimum';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import { shapeTextLine } from '../../../../r3f/controls/native/text/textLine';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { LineEditExpandMode } from '../../../../godot/scene/gui';

/**
 * LineEdit's own theme font key, `SceneStringName(font)`, which the default theme registers under LineEdit. This
 * module and `Component.tsx` both pass it to `resolveNodeFontMetrics`, so they shape in the same font.
 */
export const LINE_EDIT_THEME_FONT_KEY = 'font';

/** `LineEdit::get_draw_mode`'s stylebox axis: the `theme_override_styles/*` key, and default-theme box, that the node's current `editable` selects. */
type LineEditStyleState = 'normal' | 'read_only';

/** The clear icon's size: the themed texture's, else the vendored icon at the theme scale. */
export function lineEditClearIconSize(n: SolveNode, scale: number): Vector2 {
  return themedIconSize(n.textureSlots, 'clear', LINE_EDIT_CLEAR_ICON_NATURAL_SIZE, scale);
}

/** `editable ?? true` (Godot's `LineEdit.editable` default) as the stylebox key it selects. */
export function resolveLineEditStyleState(editable: boolean | undefined): LineEditStyleState {
  return editable === false ? 'read_only' : 'normal';
}

/** The theme items `LineEdit::get_minimum_size` reads, of a LineEdit or of the LineEdit inside another Control. */
export interface LineEditField {
  normal: StyleBoxFlatData;
  readOnly: StyleBoxFlatData;
  /** `minimum_character_width`, in em widths of 'W'. */
  minimumCharacterWidth: number;
}

function lineEditField(items: Pick<SolveNode, 'styleBoxes' | 'constants'>): LineEditField {
  return {
    normal: requiredThemeItem(items.styleBoxes, 'normal'),
    readOnly: requiredThemeItem(items.styleBoxes, 'read_only'),
    minimumCharacterWidth: requiredThemeItem(items.constants, 'minimum_character_width'),
  };
}

/**
 * `NOTIFICATION_DRAW` (`line_edit.cpp:1430-1442`) has three text states. A field showing its
 * placeholder reads `font_placeholder_color` whatever its `editable`, so the placeholder test runs
 * first, in `_shape()`'s branch order (`displayText.ts`).
 */
type LineEditTextState = 'normal' | 'read_only' | 'placeholder';

/** `using_placeholder` wins over `editable`: a placeholder is never editable or read-only text. */
export function resolveLineEditTextState(
  editable: boolean | undefined,
  isPlaceholder: boolean
): LineEditTextState {
  if (isPlaceholder) return 'placeholder';
  return editable === false ? 'read_only' : 'normal';
}

/** LineEdit reads one `font_size` key for every state but a colour key per text state, as the table's `LineEdit` items show. */
const LINE_EDIT_THEME_KEYS: Record<LineEditTextState, TextThemeKeys> = {
  normal: { sizeKey: 'font_size', colorKey: 'font_color' },
  read_only: { sizeKey: 'font_size', colorKey: 'font_uneditable_color' },
  placeholder: { sizeKey: 'font_size', colorKey: 'font_placeholder_color' },
};

/** This LineEdit's theme font size and colour for `state`: its overrides, else the ancestor Theme chain, else the default theme table. */
export function lineEditTextTheme(
  n: ShareNode,
  props: LineEditProperties,
  state: LineEditTextState
): ResolvedTextTheme {
  return resolveTextTheme(n, props, LINE_EDIT_THEME_KEYS[state]);
}

/**
 * The selection `NOTIFICATION_DRAW` paints (`line_edit.cpp:1491-1506,1534`): a rect from the first selected glyph
 * to the end of the last, clipped to `x_ofs..ofs_max`, and the glyphs it covers drawn in `font_selected_color`.
 * `selected` and `unselected` split `layout`'s glyphs, each keeping its own pen x.
 */
export function lineEditSelection(
  layout: TextLayoutResult,
  selection: { begin: number; end: number },
  penXPx: number,
  ofsMaxPx: number
): { rect: { x: number; w: number } | null; selected: TextLayoutResult; unselected: TextLayoutResult } {
  const isSelected = (glyph: GlyphPlacement) =>
    glyph.sourceIndex !== undefined &&
    glyph.sourceIndex >= selection.begin &&
    glyph.sourceIndex + glyph.char.length <= selection.end;
  const withGlyphs = (glyphsOf: (line: TextLineLayout) => GlyphPlacement[]): TextLayoutResult => ({
    ...layout,
    lines: layout.lines.map((line) => ({ ...line, glyphs: glyphsOf(line) })),
  });
  const selected = withGlyphs((line) => line.glyphs.filter(isSelected));
  const unselected = withGlyphs((line) => line.glyphs.filter((glyph) => !isSelected(glyph)));
  const covered = selected.lines.flatMap((line) => line.glyphs);
  if (covered.length === 0) return { rect: null, selected, unselected };
  const left = penXPx + minOf(covered.map((glyph) => glyph.x));
  const right = Math.min(penXPx + maxOf(covered.map((glyph) => glyph.x + glyph.advance)), ofsMaxPx);
  return { rect: right > left ? { x: left, w: right - left } : null, selected, unselected };
}

/** `LineEdit::_get_right_icon_size` (`line_edit.cpp:373-406`) */
export function lineEditRightIconSize(
  naturalSize: Vector2,
  iconExpandMode: number,
  fontHeightPx: number,
  controlSize: Vector2,
  rightIconScale: number
): Vector2 {
  switch (iconExpandMode) {
    case LineEditExpandMode.EXPAND_MODE_FIT_TO_TEXT:
      return { x: fontHeightPx, y: fontHeightPx };
    case LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT: {
      const width = Math.fround(controlSize.x);
      const scale = Math.fround(rightIconScale);
      // No guard on a side of 0, as in Godot: the width is then infinite or NaN, and the caller casts it.
      let iconHeight = Math.fround(controlSize.y);
      let iconWidth = Math.fround(Math.fround(naturalSize.x * iconHeight) / naturalSize.y);
      if (iconWidth > width) {
        iconWidth = width;
        iconHeight = Math.fround(Math.fround(naturalSize.y * iconWidth) / naturalSize.x);
      }
      return { x: Math.fround(iconWidth * scale), y: Math.fround(iconHeight * scale) };
    }
    case LineEditExpandMode.EXPAND_MODE_ORIGINAL_SIZE:
    default:
      return naturalSize;
  }
}

/**
 * `right_icon` (`ADD_PROPERTY` line_edit.cpp:3526) in the node's own resource scope, keyed
 * `'right_icon'`, and the `clear` theme icon (`BIND_THEME_ITEM_CUSTOM` line_edit.cpp:3547), keyed
 * `'clear'` once the theme walk resolves one, as `checkbox/nativeSolver.ts`'s `checkBoxTextureSlots` does.
 */
export const lineEditTextureSlots: TextureSlotsFn = (
  node: TscnNode,
  themedIcons: Readonly<Record<string, ThemedIconRef>> = {}
) => {
  const props = node.properties as LineEditProperties;
  const requests: TextureSlotRequest[] = [];
  if (props.rightIcon !== undefined) requests.push({ key: 'right_icon', ref: props.rightIcon });
  const clear = themedIcons.clear;
  if (clear) requests.push(themedSlotRequest('clear', clear));
  return requests;
};

/**
 * `LineEdit::_shape` (`line_edit.cpp:3104-3112`): the shown string, the text or the placeholder, in
 * `text_direction`, `language` and the structured override, with no wrap and no `line_spacing`.
 * The minimum size and the painter both read it.
 */
export function shapeLineEditText(
  text: string,
  props: Pick<LineEditProperties, 'drawControlChars'>,
  options: TextBidiOptions & { fontSizePx: number; fontMetrics: FontMetrics }
): TextLayoutResult {
  return shapeTextLine(text, { ...options, preserveControl: props.drawControlChars });
}

/**
 * `style_min_size` of `LineEdit::get_minimum_size` (`line_edit.cpp:2475`): the larger of the `normal` and
 * `read_only` minimum sizes, whatever `editable` says. Each caller passes the boxes it resolved.
 */
function lineEditStyleMinSize({ normal, readOnly }: LineEditField): Vector2 {
  const normalMargin = contentMarginSize(normal);
  const readOnlyMargin = contentMarginSize(readOnly);
  return { x: Math.max(normalMargin.x, readOnlyMargin.x), y: Math.max(normalMargin.y, readOnlyMargin.y) };
}

/** The text part of `LineEdit::get_minimum_size`'s width (`:2447-2451`): `minimum_character_width` ems of "W". */
function lineEditTextMinimumWidth(field: LineEditField, emWidthPx: number): number {
  return field.minimumCharacterWidth * emWidthPx;
}

/**
 * `LineEdit::get_minimum_size` (`line_edit.cpp:2443-2477`): `minimum_character_width` em widths of
 * 'W', widened to `full_width + caret_width` with `expand_to_text_length`, plus the widest icon, by
 * `min_size.height = MAX(shaped height, font->get_height(font_size))`, plus the larger of the `normal`
 * and `read_only` style minimum sizes.
 */
export const lineEditMinimumSize: MinimumSizeFn = (n, ctx) =>
  hasFittedIcon(n)
    ? fittedIconMinimumSize(n, ctx, (node, size) => minimumSizeAt(node, ctx, size))
    : minimumSizeAt(n, ctx, VECTOR2_ZERO);

/** A LineEdit's shaped text, or its placeholder, and the width of an em, which its minimum size counts in. */
const lineEditText = defineShare((n) => {
  const props = n.node.properties as LineEditProperties;
  const { fontSizePx } = lineEditTextTheme(n, props, 'normal');
  const fontMetrics = resolveNodeFontMetrics(n, LINE_EDIT_THEME_FONT_KEY);
  // `line_edit.cpp:3104-3112`
  const { text } = lineEditDisplayText(props);
  return {
    shaped: shapeLineEditText(text, props, { ...controlBidiOptions(props, n), fontSizePx, fontMetrics }),
    emWidthPx: shapeTextLine('W', { fontSizePx, fontMetrics }).widthPx,
    fontHeightPx: getFontChainHeightPx(fontMetrics, fontSizePx),
  };
});

/** `get_minimum_size()` while `get_size()` is `controlSize`, which only a fitted icon reads. */
function minimumSizeAt(n: SolveNode, ctx: SolveContext, controlSize: Vector2): Vector2 {
  const props = n.node.properties as LineEditProperties;
  const { shaped, emWidthPx, fontHeightPx } = lineEditText(n, ctx.theme);

  // The draw pass reads only the active box. A wider read-only override floors an editable field too.
  const field = lineEditField(n);
  const styleMinSize = lineEditStyleMinSize(field);

  let width = lineEditTextMinimumWidth(field, ctx.measureText ? emWidthPx : 0);

  if (props.expandToTextLength && ctx.measureText) {
    const fullWidthPx = shapedTextSizeWidthPx(shaped.widthPx);
    const caretWidthPx = requiredThemeItem(n.constants, 'caret_width');
    width = Math.max(width, fullWidthPx + caretWidthPx);
  }

  const iconExpandMode = props.iconExpandMode ?? LineEditExpandMode.EXPAND_MODE_ORIGINAL_SIZE;
  const rightIconScale = props.rightIconScale ?? 1;
  const minimumIconSize = (naturalSize: Vector2) =>
    lineEditRightIconSize(naturalSize, iconExpandMode, fontHeightPx, controlSize, rightIconScale);

  let height = Math.max(shaped.heightPx, fontHeightPx);
  let iconMaxWidth = 0;
  const rightIconNaturalSize = n.textureSlots['right_icon'];
  if (rightIconNaturalSize) {
    const size = minimumIconSize(rightIconNaturalSize);
    height = Math.max(height, size.y);
    iconMaxWidth = doubleToInt32(size.x);
  }
  // `icon_max_width` is the max of the two icons, never their sum. The clear button counts even
  // without text: `get_minimum_size` has no `using_placeholder` gate, unlike the draw path.
  if (props.clearButtonEnabled) {
    const size = minimumIconSize(lineEditClearIconSize(n, ctx.theme.scale));
    height = Math.max(height, size.y);
    iconMaxWidth = doubleToInt32(cMax(iconMaxWidth, size.x));
  }
  width += iconMaxWidth;

  return {
    x: styleMinSize.x + width,
    y: styleMinSize.y + height,
  };
}

// Draw-time layout: the content rect for clipping and the text pen offset.

interface LineEditContentInput {
  /** This Control's own solved rect size, Godot px. */
  rectSize: Vector2;
  /** The active StyleBox's content margins (`style->get_margin(SIDE_*)`), not the max of both that `lineEditMinimumSize` floors against. */
  styleMargin: { left: number; top: number; right: number; bottom: number };
  /** `HorizontalAlignment` (`alignment` property). */
  alignment: number;
  /** The shaped display text's natural unwrapped width, `0` when nothing draws. */
  textWidthPx: number;
  /** The shaped display text's own natural height. */
  textHeightPx: number;
  /** Whether `right_icon` or the clear button draws this frame (`line_edit.cpp:1444`). It gates the whole icon re-derive, which does more than subtract a zero width. Defaults `false`. */
  hasIcon?: boolean;
  /** The active icon's resolved width (`lineEditRightIconSize`), read only while `hasIcon`. Defaults `0`. */
  iconWidthPx?: number;
  /** `is_layout_rtl()` (`SolveNode.rtl`). Defaults `false`. */
  rtl?: boolean;
}

interface LineEditContentLayout {
  /** The text box's top-left, local Godot px, for `<TextRun>`, which anchors each line at its baseline from there. */
  textOffset: Vector2;
  /** `ofs_max` (`line_edit.cpp:1420,1482`): the rightmost x a glyph pen may reach, and RIGHT alignment's caret fallback x (`lineEditCaretRect`). */
  ofsMaxPx: number;
}

/**
 * `NOTIFICATION_DRAW` (`line_edit.cpp:1392-1427`, icon inset `:1444-1485`): the `switch (alignment)`
 * for `x_ofs`, the `y_area`/`y_ofs` centring and the active icon's inset. A static preview has no
 * `scroll_offset`. Every `int(...)` truncates toward zero, so this uses `Math.trunc`: `Math.floor`
 * rounds a negative intermediate the other way.
 */
export function layoutLineEditContent(input: LineEditContentInput): LineEditContentLayout {
  const {
    rectSize,
    styleMargin,
    alignment,
    textWidthPx,
    textHeightPx,
    hasIcon = false,
    iconWidthPx = 0,
    rtl = false,
  } = input;

  /** The LEFT/FILL and RIGHT arms, which `is_layout_rtl()` swaps (`:1397-1421`, `:1399-1403,1415-1419`). */
  const trailingEdgeX = Math.max(
    styleMargin.left,
    Math.trunc(rectSize.x - Math.ceil(styleMargin.right + textWidthPx))
  );

  let xOfs: number;
  switch (alignment) {
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_CENTER: {
      const totalMargin = styleMargin.left + styleMargin.right;
      const iconTerm = hasIcon ? iconWidthPx : 0;
      const diff = doubleToInt32(rectSize.x - totalMargin - textWidthPx - iconTerm);
      const centered = Math.trunc(diff / 2);
      xOfs = styleMargin.left + Math.max(0, centered);
      break;
    }
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_RIGHT:
      xOfs = rtl ? styleMargin.left : trailingEdgeX;
      break;
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT:
    case HorizontalAlignment.HORIZONTAL_ALIGNMENT_FILL:
    default:
      xOfs = rtl ? trailingEdgeX : styleMargin.left;
      break;
  }

  // The icon re-derive (`:1466-1480`), ported as written: LEFT/RIGHT/FILL subtract the icon width and
  // the right margin again (`:1477`). Under RTL the icon sits at the left margin, so the text floors
  // past it (`:1473-1474`), and CENTER shifts by the icon width (`:1469-1471`).
  if (hasIcon) {
    if (alignment === HorizontalAlignment.HORIZONTAL_ALIGNMENT_CENTER) {
      if (rtl) xOfs = doubleToInt32(xOfs + iconWidthPx);
    } else {
      xOfs = doubleToInt32(
        rtl
          ? cMax(styleMargin.left + iconWidthPx, xOfs)
          : cMax(styleMargin.left, xOfs - iconWidthPx - styleMargin.right)
      );
    }
  }

  // int y_area = height - style->get_minimum_size().height; (line_edit.cpp:1426), with the active
  // style's top and bottom margins (`style_box.cpp:35-40`), truncated toward zero on assignment.
  const yArea = Math.trunc(rectSize.y - styleMargin.top - styleMargin.bottom);
  // int y_ofs = style->get_offset().y + (y_area - text_height) / 2; (line_edit.cpp:1427). The offset's
  // Y is the active style's top margin (style_box.cpp:87-89), and the sum truncates on assignment.
  const yOfs = Math.trunc(styleMargin.top + (yArea - textHeightPx) / 2);

  // int ofs_max = width - style->get_margin(SIDE_RIGHT); ofs_max -= right_icon_size.width;
  // (line_edit.cpp:1420,1482). Both truncate, and the icon term applies only when `!rtl` (:1481-1483).
  const ofsMaxPx = doubleToInt32(rectSize.x - styleMargin.right - (hasIcon && !rtl ? iconWidthPx : 0));

  return { textOffset: { x: xOfs, y: yOfs }, ofsMaxPx };
}

/**
 * The glyphs `NOTIFICATION_DRAW` draws, fill and outline ring alike (`line_edit.cpp:1512-1545`): a glyph
 * whose advance box ends past `ofs_max` is dropped whole, not clipped. The walk stops there, and at a
 * glyph that ends on `ofs_max`, since the pen has reached it. The left test `ceil(ofs.x) >= x_ofs`
 * always holds without a `scroll_offset`. Each line keeps its `widthPx`, the width the alignment used.
 */
export function lineEditDrawnLayout(
  layout: TextLayoutResult,
  penXPx: number,
  ofsMaxPx: number
): TextLayoutResult {
  return { ...layout, lines: layout.lines.map((line) => drawnLine(line, penXPx, ofsMaxPx)) };
}

function drawnLine(line: TextLineLayout, penXPx: number, ofsMaxPx: number): TextLineLayout {
  const glyphs: GlyphPlacement[] = [];
  for (const glyph of line.glyphs) {
    const endX = penXPx + glyph.x + glyph.advance;
    if (endX > ofsMaxPx) break;
    glyphs.push(glyph);
    if (endX === ofsMaxPx) break;
  }
  return { ...line, glyphs };
}

/**
 * The caret block (`line_edit.cpp:1546-1585`) for a static preview: column 0, no selection, IME or
 * scroll. With real text the caret sits at the pen origin `ofs = (x_ofs, y_ofs + ascent)` (`:1608`),
 * `textPenX` for every alignment. Y comes from `fontHeightPx` in both branches: with one face,
 * `font->get_height(font_size)` (`:1553`) equals `text_height`, and an empty field has no layout.
 */
export function lineEditCaretRect(input: {
  rectSize: Vector2;
  styleMargin: { left: number; top: number; right: number; bottom: number };
  alignment: number;
  fontHeightPx: number;
  isPlaceholder: boolean;
  /** The real branch's pen-start x, `content.textOffset.x`. */
  textPenX: number;
  /** `right_icon`'s raw natural width, `0` when absent, for the fallback CENTER arm only. */
  rightIconRawWidthPx: number;
  /** `ofs_max`: the fallback RIGHT arm under LTR, and LEFT/FILL under RTL. */
  ofsMaxPx: number;
  caretWidthPx: number;
  /** `is_layout_rtl()` (`SolveNode.rtl`). Defaults `false`. */
  rtl?: boolean;
}): Rect2 {
  const {
    rectSize,
    styleMargin,
    alignment,
    fontHeightPx,
    isPlaceholder,
    textPenX,
    rightIconRawWidthPx,
    ofsMaxPx,
    caretWidthPx,
    rtl = false,
  } = input;

  const yArea = Math.trunc(rectSize.y - styleMargin.top - styleMargin.bottom);
  const y = Math.trunc(styleMargin.top + (yArea - fontHeightPx) / 2);

  let x: number;
  if (!isPlaceholder) {
    x = textPenX;
  } else {
    // `using_placeholder` means `text` is empty, whether or not a placeholder shows (`:1552-1585`).
    // LEFT/FILL and RIGHT swap under RTL (`:1560-1584`). CENTER reads `right_icon`'s raw width
    // (`right_icon->get_width()`, `:1570`), never the expand-mode size or the clear button.
    switch (alignment) {
      case HorizontalAlignment.HORIZONTAL_ALIGNMENT_CENTER: {
        const totalMargin = styleMargin.left + styleMargin.right;
        const inner = Math.trunc(rectSize.x - totalMargin - rightIconRawWidthPx);
        x = styleMargin.left + Math.max(0, Math.trunc(inner / 2));
        break;
      }
      case HorizontalAlignment.HORIZONTAL_ALIGNMENT_RIGHT:
        // RTL puts it at `x_ofs`, which the caller already resolved as `textPenX` (:1578-1584).
        x = rtl ? textPenX : ofsMaxPx;
        break;
      case HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT:
      case HorizontalAlignment.HORIZONTAL_ALIGNMENT_FILL:
      default:
        x = rtl ? ofsMaxPx : styleMargin.left;
        break;
    }
  }

  return { x, y, w: caretWidthPx, h: fontHeightPx };
}
