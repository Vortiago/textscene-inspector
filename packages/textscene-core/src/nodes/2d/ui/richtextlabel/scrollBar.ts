/**
 * RichTextLabel's vertical scrollbar: it shows when `scroll_active` holds and the text is taller
 * than the control, and the text then wraps beside it (`_update_scroll_exceeds`,
 * `scene/gui/rich_text_label.cpp:3801-3830`). Only the top of the text is in frame, so the bar
 * scrolls only to the foot (`scroll_following`) or to where `scroll_following_visible_characters` leaves it.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import {
  scrollBarGrabberGeometry,
  scrollBarGrabberRect,
  scrollBarMinimumSize,
  type ScrollBarBoxes,
  type ScrollBarPlacement,
} from '../shared/scrollBarSolver';
import { RANGE_DEFAULT_MAX, clampRangeValue } from '../shared/range';
import type { Rect2 } from '../../../../godot/math/rect2';
import { richTextWrapWidthPx } from './textRect';
import {
  richTextContentHeightPx,
  richTextScrollHeightPx,
  type RichTextLayout,
  type StyledTextRun,
} from './nativeSolver';

/** The text shaped at one wrap width. */
interface RichTextShape {
  runs: StyledTextRun[];
  layout: RichTextLayout;
}

interface RichTextShapeBesideScrollBar extends RichTextShape {
  /** The width the text wrapped at: the text rect's, less the bar's when it shows. */
  wrapWidthPx: number;
  /** The height at that width that `vertical_alignment` reads, which can differ from the scroll range. */
  contentHeightPx: number;
  /** Where the lines begin in the control: past the left margin, and past a bar that RTL mirrors. */
  textOriginXPx: number;
  /** How far the scroll value has moved the text up. */
  scrollOffsetPx: number;
  /** The bar in the label's own space, or `null` where Godot hides it. */
  scrollBar: ScrollBarPlacement | null;
}

/** The label the text wraps in: its size, its text rect, its scroll properties and its layout direction. */
interface RichTextBox {
  w: number;
  h: number;
  textRect: Rect2;
  scrollActive: boolean;
  scrollFollowing: boolean;
  scrollFollowingVisibleCharacters: boolean;
  rtl: boolean;
}

/** `Range` holds the page at 0 or more (`rich_text_label.cpp:3826`, `range.cpp:255`). */
function pageHeightPx(box: RichTextBox): number {
  return Math.max(0, box.textRect.h);
}

/** At an edge of the control, not of the text rect (`rich_text_label.cpp:2370-2373,8211-8213`). */
function scrollBarPlacement(
  box: RichTextBox,
  scrollHeightPx: number,
  scrollOffsetPx: number,
  widthPx: number,
  boxes: ScrollBarBoxes
): ScrollBarPlacement {
  const size = { x: widthPx, y: box.h };
  const ratio = scrollOffsetPx / scrollHeightPx;
  const grabber = scrollBarGrabberGeometry(true, size.y, boxes, 0, scrollHeightPx, pageHeightPx(box), ratio);
  return {
    visible: true,
    rect: { x: box.rtl ? 0 : box.w - widthPx, y: 0, w: size.x, h: size.y },
    grabberRect: scrollBarGrabberRect(true, size, grabber, boxes),
  };
}

/**
 * The scroll value: the foot for `scroll_following`, which wins (`:3827-3828`), else where
 * `scroll_following_visible_characters` leaves it, else the top. `_update_follow_vc` (`:5209-5221`)
 * runs before any line is shaped, so it scrolls to the bar's default max, which `Range` clamps to the foot.
 */
function scrollOffsetOf(box: RichTextBox, scrollHeightPx: number): number {
  const footPx = clampRangeValue(scrollHeightPx, 0, scrollHeightPx, pageHeightPx(box));
  if (box.scrollFollowing) return footPx;
  return box.scrollFollowingVisibleCharacters ? Math.min(RANGE_DEFAULT_MAX, footPx) : 0;
}

/** `shapeAt` takes the wrap width, since a `%` image reads it too (`rich_text_label.cpp:503`). */
export function shapeBesideScrollBar(
  shapeAt: (wrapWidthPx: number) => RichTextShape,
  box: RichTextBox,
  /** The boxes of the `VScrollBar` the label creates inside itself (`rich_text_label.cpp:8207`). */
  boxes: ScrollBarBoxes
): RichTextShapeBesideScrollBar {
  const fullWidthPx = richTextWrapWidthPx(box.textRect, 0);
  const full = shapeAt(fullWidthPx);
  const fullHeightPx = richTextScrollHeightPx(full.runs, full.layout);
  // `_notification` shows the bar of a label that follows its visible characters, even one that fits (`:2659-2667`).
  const showsBar = box.scrollActive && (box.scrollFollowingVisibleCharacters || fullHeightPx > box.h);
  if (!showsBar) {
    // The value moves whether or not the bar shows (`:3827-3830`).
    return {
      ...full,
      wrapWidthPx: fullWidthPx,
      contentHeightPx: richTextContentHeightPx(full.runs, full.layout),
      textOriginXPx: box.textRect.x,
      scrollOffsetPx: scrollOffsetOf(box, fullHeightPx),
      scrollBar: null,
    };
  }
  const { x: barWidthPx } = scrollBarMinimumSize(true, boxes);
  const wrapWidthPx = richTextWrapWidthPx(box.textRect, barWidthPx);
  const beside = shapeAt(wrapWidthPx);
  const scrollHeightPx = richTextScrollHeightPx(beside.runs, beside.layout);
  // A `%` image narrows beside the bar, so this can be shorter than the page (`range.cpp:192-196`).
  const scrollOffsetPx = scrollOffsetOf(box, scrollHeightPx);
  return {
    ...beside,
    wrapWidthPx,
    contentHeightPx: richTextContentHeightPx(beside.runs, beside.layout),
    textOriginXPx: box.textRect.x + (box.rtl ? barWidthPx : 0),
    scrollOffsetPx,
    scrollBar: scrollBarPlacement(box, scrollHeightPx, scrollOffsetPx, barWidthPx, boxes),
  };
}
