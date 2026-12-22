/**
 * Tests RichTextLabel's vertical scrollbar against `scene/gui/rich_text_label.cpp:3801-3830`. The
 * expected values are measured through `pnpm ref:godot` on `unit-rich-text-label-scrollbar.tscn`:
 * a 160x40 label shows an 8px bar over its right edge and wraps "Wave rift over" / "quiet stone
 * and" / "amber light", where the same label without the bar wraps "Wave rift over quiet" /
 * "stone and amber" / "light".
 */
import { describe, expect, it } from 'vitest';
import { defaultScrollBarBoxes } from '../shared/testing/scrollBarBoxes';
import { visualChars } from '../../../../r3f/controls/native/text/textLayout.testkit';
import { controlNode, solveNode } from '../../../../r3f/controls/native/testing/solveNode';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { resolveRichTextFaces, richTextStylesInUse } from './styleFaces';
import { richTextContentHeightPx, shapeRichText, styledTextRuns } from './nativeSolver';
import { shapeBesideScrollBar } from './scrollBar';
import type { RichTextLabelProperties } from './types';

const TEXT = 'Wave rift over quiet stone and amber light';
const FONT_SIZE_PX = 16;
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const BAR = defaultScrollBarBoxes(1).vertical;

/** The default theme's separations (`default_theme.cpp:1217-1218`). */
const NO_SEPARATIONS = { lineSeparationPx: 0, paragraphSeparationPx: 0 };

/** Shapes `text` at the width the scrollbar logic asks for, as the painter does. */
function shapingOf(text: string, separations = NO_SEPARATIONS) {
  const label: SolveNode = {
    ...solveNode(),
    path: 'Label',
    node: controlNode('Label', 'RichTextLabel', { name: 'Label', text }),
  };
  return (wrapWidthPx: number) => {
    const props = label.node.properties as RichTextLabelProperties;
    const runs = styledTextRuns(label, props, WHITE, FONT_SIZE_PX, wrapWidthPx);
    const layout = shapeRichText(runs, resolveRichTextFaces(label, richTextStylesInUse(runs)), {
      fontSizePx: FONT_SIZE_PX,
      boxWidthPx: wrapWidthPx,
      autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART,
      ...separations,
    });
    return { runs, layout };
  };
}

const shapeAt = shapingOf(TEXT);

type LabelBox = Parameters<typeof shapeBesideScrollBar>[1];

/** A left-to-right label of `size` with an empty `normal` box, that scrolls by no property. */
function labelBox({ w, h }: { w: number; h: number }, fields: Partial<LabelBox> = {}): LabelBox {
  return {
    w,
    h,
    textRect: { x: 0, y: 0, w, h },
    scrollActive: true,
    rtl: false,
    scrollFollowing: false,
    scrollFollowingVisibleCharacters: false,
    ...fields,
  };
}

function wrappedLines(
  size: { w: number; h: number },
  scrollActive: boolean,
  rtl = false,
  scrollFollowing = false
) {
  const shaped = shapeBesideScrollBar(shapeAt, labelBox(size, { scrollActive, rtl, scrollFollowing }), BAR);
  return { ...shaped, lines: shaped.layout.lines.map(visualChars) };
}

describe('shapeBesideScrollBar (rich_text_label.cpp:3801-3830)', () => {
  it('shows the bar and wraps beside it when the text is taller than the rect', () => {
    const { scrollBar, wrapWidthPx, lines } = wrappedLines({ w: 160, h: 40 }, true);
    expect(wrapWidthPx).toBe(152);
    expect(lines).toEqual(['Wave rift over', 'quiet stone and', 'amber light']);
    expect(scrollBar).toMatchObject({ visible: true, rect: { x: 152, y: 0, w: 8, h: 40 } });
  });

  it('reports the height of the text at the width it wrapped at', () => {
    const { contentHeightPx, layout, runs } = wrappedLines({ w: 160, h: 40 }, true);
    expect(contentHeightPx).toBe(richTextContentHeightPx(runs, layout));
    expect(contentHeightPx).toBeGreaterThan(40);
  });

  it('puts the grabber at the top, its height the page over the text height', () => {
    const { scrollBar } = wrappedLines({ w: 160, h: 40 }, true);
    // Godot paints the grabber on rows 20 to 46 of the 20-to-59 bar: 27 rows.
    expect(scrollBar?.grabberRect).toMatchObject({ x: 0, y: 0, w: 8 });
    expect(scrollBar?.grabberRect.h).toBeGreaterThanOrEqual(26.5);
    expect(scrollBar?.grabberRect.h).toBeLessThanOrEqual(27.5);
  });

  // A layout-RTL label mirrors its anchored bar to the left edge, and every line starts after it
  // (`_draw_line`, `rich_text_label.cpp:990-996`; `control.cpp:1785-1787`).
  it('mirrors the bar to the left edge and starts the lines after it under an RTL layout', () => {
    const { scrollBar, wrapWidthPx, textOriginXPx } = wrappedLines({ w: 160, h: 40 }, true, true);
    expect(scrollBar?.rect).toEqual({ x: 0, y: 0, w: 8, h: 40 });
    expect(wrapWidthPx).toBe(152);
    expect(textOriginXPx).toBe(8);
  });

  it('starts the lines at the left edge beside a right-hand bar', () => {
    expect(wrappedLines({ w: 160, h: 40 }, true).textOriginXPx).toBe(0);
  });

  it('starts the lines at the left edge when no bar shows, whatever the layout direction', () => {
    expect(wrappedLines({ w: 160, h: 40 }, false, true).textOriginXPx).toBe(0);
  });

  // `scroll_following` sets the value to the text height (`:3827-3828`), which `Range` clamps to
  // `max - page` (`range.cpp:192-194`). Godot paints a 160x40 label's text 29 rows up, 69 - 40.
  it('scrolls the text to its foot when scroll_following is set', () => {
    const { scrollBar, scrollOffsetPx } = wrappedLines({ w: 160, h: 40 }, true, false, true);
    expect(scrollOffsetPx).toBe(29);
    // The bar covers rows 20 to 59 and the grabber rows 33 to 59.
    expect(scrollBar!.grabberRect.y).toBeCloseTo(13, 0);
    expect(scrollBar!.grabberRect.y + scrollBar!.grabberRect.h).toBeCloseTo(40, 6);
  });

  // Measured through `pnpm ref:godot` on `unit-rich-text-label-scrollbar-following.tscn`'s
  // `scroll_active = false` variant: the value follows the text height with no bar showing.
  it('scrolls the text to its foot when scroll_following is set and scroll_active is not', () => {
    const { scrollBar, scrollOffsetPx } = wrappedLines({ w: 160, h: 40 }, false, false, true);
    expect(scrollBar).toBeNull();
    expect(scrollOffsetPx).toBe(29);
  });

  // A `%` image narrows with the wrap width, so the text beside the bar can be shorter than the
  // rect. `Range` clamps the value to `min` after `max - page` (`range.cpp:192-196`).
  it('keeps the text at its top when the text beside the bar is shorter than the rect', () => {
    const shorterBeside = (wrapWidthPx: number) => shapeAt(wrapWidthPx < 160 ? 1000 : wrapWidthPx);
    const box = labelBox({ w: 160, h: 40 }, { scrollFollowing: true });
    expect(shapeBesideScrollBar(shorterBeside, box, BAR).scrollOffsetPx).toBe(0);
  });

  it('keeps the text at its top without scroll_following', () => {
    expect(wrappedLines({ w: 160, h: 40 }, true).scrollOffsetPx).toBe(0);
  });

  it('keeps the text at its top when it fits, whatever scroll_following says', () => {
    expect(wrappedLines({ w: 160, h: 80 }, true, false, true).scrollOffsetPx).toBe(0);
  });

  it('shows no bar and wraps at the full width when scroll_active is false', () => {
    const { scrollBar, wrapWidthPx, lines } = wrappedLines({ w: 160, h: 40 }, false);
    expect(scrollBar).toBeNull();
    expect(wrapWidthPx).toBe(160);
    expect(lines).toEqual(['Wave rift over quiet', 'stone and amber', 'light']);
  });

  it('shows no bar when the text fits the rect', () => {
    const { scrollBar, wrapWidthPx, lines } = wrappedLines({ w: 160, h: 80 }, true);
    expect(scrollBar).toBeNull();
    expect(wrapWidthPx).toBe(160);
    expect(lines).toHaveLength(3);
  });

  it('shows no bar when the text is exactly as tall as the rect', () => {
    const { scrollBar } = wrappedLines({ w: 160, h: 69 }, true);
    expect(scrollBar).toBeNull();
  });
});

// `get_content_height` leaves out last separations that the scroll range counts (`rich_text_label.cpp:555`).
describe('shapeBesideScrollBar with separations', () => {
  const following = (separations: typeof NO_SEPARATIONS, h: number) =>
    shapeBesideScrollBar(
      shapingOf(TEXT, separations),
      labelBox({ w: 160, h }, { scrollFollowing: true }),
      BAR
    );

  it('scrolls over the separations of every line and of the paragraph', () => {
    // 3 * (23 + 8) + 12 = 105, less the page of 40.
    expect(following({ lineSeparationPx: 8, paragraphSeparationPx: 12 }, 40).scrollOffsetPx).toBe(65);
  });

  it('compares and scrolls by the height with the last separations, and reports the height without them', () => {
    // The range is 3 * (23 - 6) + 20 = 71 and the content 3 * 23 - 2 * 6 = 57, on either side of 60.
    const shaped = following({ lineSeparationPx: -6, paragraphSeparationPx: 20 }, 60);
    expect(shaped.scrollBar).not.toBeNull();
    expect(shaped.scrollOffsetPx).toBe(11);
    expect(shaped.contentHeightPx).toBe(57);
  });

  // Measured in Godot 4.6.3: an empty text holds one line of no height, which still adds its separations.
  it.each([
    { name: 'the default separations', separations: NO_SEPARATIONS, h: 8, showsBar: false },
    {
      name: 'separations as tall as the rect',
      separations: { lineSeparationPx: 8, paragraphSeparationPx: 12 },
      h: 20,
      showsBar: false,
    },
    {
      name: 'separations taller than the rect',
      separations: { lineSeparationPx: 8, paragraphSeparationPx: 12 },
      h: 19,
      showsBar: true,
    },
  ])('gives a label with no text a bar only for its separations: $name', ({ separations, h, showsBar }) => {
    const { scrollBar } = shapeBesideScrollBar(shapingOf('', separations), labelBox({ w: 140, h }), BAR);
    expect(scrollBar !== null).toBe(showsBar);
  });
});

// `scroll_following_visible_characters` runs `_update_follow_vc` (`rich_text_label.cpp:5209-5221`) when
// the scene loads, before any line is shaped. `get_line_count()` is 0 there, so the position is the
// bar's default max, 100 (`range.h:41`), and `_notification` (`:2659-2667`) shows the bar for it
// whatever the text height. Measured through `pnpm ref:godot` on
// `unit-rich-text-label-visible-characters-follow.tscn`.
describe('shapeBesideScrollBar with scroll_following_visible_characters (rich_text_label.cpp:2659-2667)', () => {
  const FIVE_PARAGRAPHS = Array.from({ length: 5 }, () => TEXT).join('\n');

  function followingVisibleCharacters(text: string, size: { w: number; h: number }, scrollActive = true) {
    const box = labelBox(size, { scrollActive, scrollFollowingVisibleCharacters: true });
    return shapeBesideScrollBar(shapingOf(text), box, BAR);
  }

  it('shows the bar and wraps beside it when the text fits the rect', () => {
    const { scrollBar, wrapWidthPx, scrollOffsetPx } = followingVisibleCharacters(TEXT, { w: 160, h: 80 });
    expect(scrollBar).toMatchObject({ visible: true, rect: { x: 152, y: 0, w: 8, h: 80 } });
    expect(wrapWidthPx).toBe(152);
    expect(scrollOffsetPx).toBe(0);
  });

  it('scrolls to the foot of text taller than the rect by less than the default max', () => {
    // 69 - 40 = 29 rows, as `scroll_following`.
    expect(followingVisibleCharacters(TEXT, { w: 160, h: 40 }).scrollOffsetPx).toBe(29);
  });

  it('stops at the default max of 100 rows', () => {
    expect(followingVisibleCharacters(FIVE_PARAGRAPHS, { w: 160, h: 40 }).scrollOffsetPx).toBe(100);
  });

  it('shows no bar when scroll_active is false, but still scrolls the text', () => {
    // The value is set whether or not the bar shows (`_update_scroll_exceeds`, `:3827-3830`).
    const { scrollBar, scrollOffsetPx } = followingVisibleCharacters(
      FIVE_PARAGRAPHS,
      { w: 160, h: 40 },
      false
    );
    expect(scrollBar).toBeNull();
    expect(scrollOffsetPx).toBe(100);
  });
});

// The bar reads the size of the control, not of the text rect (`rich_text_label.cpp:3805,3846,8211-8213`).
describe('shapeBesideScrollBar with a normal box that has margins', () => {
  /** A 160 px wide text rect 10 px in from the left and 12 px from the top. */
  const inset = (h: number, fields: Partial<LabelBox> = {}) =>
    shapeBesideScrollBar(
      shapeAt,
      labelBox({ w: 184, h }, { textRect: { x: 10, y: 12, w: 160, h: h - 17 }, ...fields }),
      BAR
    );

  it('wraps in the text rect beside the bar, which stays at the edge of the control', () => {
    const { wrapWidthPx, scrollBar } = inset(60);
    expect(wrapWidthPx).toBe(152);
    expect(scrollBar?.rect).toEqual({ x: 176, y: 0, w: 8, h: 60 });
  });

  it('shows the bar only for a text taller than the control, not than the text rect', () => {
    expect(inset(69).scrollBar).toBeNull();
    expect(inset(68).scrollBar).not.toBeNull();
  });

  it('scrolls by a page as tall as the text rect, bar or no bar', () => {
    expect(inset(60, { scrollFollowing: true }).scrollOffsetPx).toBe(69 - 43);
    expect(inset(69, { scrollFollowing: true }).scrollOffsetPx).toBe(69 - 52);
  });

  it('scrolls by the whole text where the margins leave no page (range.cpp:255)', () => {
    expect(inset(10, { scrollFollowing: true }).scrollOffsetPx).toBe(69);
  });

  it('starts the lines at the left margin, after a bar that an RTL layout mirrors to the left', () => {
    expect(inset(80).textOriginXPx).toBe(10);
    expect(inset(60, { rtl: true }).textOriginXPx).toBe(18);
  });

  it('wraps at a whole pixel width', () => {
    const textRect = { x: 0.5, y: 0, w: 159.5, h: 80 };
    expect(shapeBesideScrollBar(shapeAt, labelBox({ w: 160, h: 80 }, { textRect }), BAR).wrapWidthPx).toBe(
      159
    );
  });
});
