/**
 * Expected numbers are hand-derived from `Button::_notification`
 * (`scene/gui/button.cpp:203-465`) and `Button::_fit_icon_size` (`:469-479`), not
 * recomputed as the code does. `text.offset` is the paragraph box's top-left: the
 * line anchor is `<TextRun>`'s (`TextRun.test.tsx`).
 */
import { describe, expect, it } from 'vitest';
import type { StyleBoxFlatData } from './styleBoxFlat';
import {
  buttonContentMinimumSize,
  buttonDrawnLabel,
  fitIconSize,
  largestStyleBoxMargins,
  layoutButtonContent,
  pickButtonStyleBox,
  resolveToggleDrawState,
  tintColor,
  trimButtonLabel,
  type ButtonContentInput,
  shapeButtonLabel,
  wrapButtonLabel,
} from './buttonBase';
import { HorizontalAlignment, VerticalAlignment } from '../../../godot/math/alignment';
import { shapeText, type TextLayoutResult, type TextLineLayout } from './text/textLayout';
import { visualChars } from './text/textLayout.testkit';
import { OPEN_SANS_FONT_METRICS } from './text/openSansFontMetrics';
import { AutowrapMode, LineBreakFlag, OverrunBehavior } from '../../../godot/text/textServerEnums';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

const {
  HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_FILL,
  HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_RIGHT,
} = HorizontalAlignment;
const { VERTICAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_TOP, VERTICAL_ALIGNMENT_BOTTOM } = VerticalAlignment;

const ZERO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 };
const ZERO_CORNERS = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };

function styleBox(overrides: Partial<StyleBoxFlatData> = {}): StyleBoxFlatData {
  return {
    bgColor: { r: 0.2, g: 0.3, b: 0.4, a: 1 },
    borderColor: { r: 0, g: 0, b: 0, a: 1 },
    borderWidth: { ...ZERO_SIDES },
    cornerRadius: { ...ZERO_CORNERS },
    expandMargin: { ...ZERO_SIDES },
    contentMargin: { ...ZERO_SIDES },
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

describe('resolveToggleDrawState', () => {
  it('is "normal" when disabled and pressed are false or undefined', () => {
    expect(resolveToggleDrawState(undefined, undefined)).toBe('normal');
    expect(resolveToggleDrawState(false, false)).toBe('normal');
  });

  it('is "pressed" for a toggle that is on', () => {
    expect(resolveToggleDrawState(false, true)).toBe('pressed');
  });

  it('is "disabled" over a toggle that is on (base_button.cpp:326-328)', () => {
    expect(resolveToggleDrawState(true, true)).toBe('disabled');
  });
});

describe('pickButtonStyleBox', () => {
  const normal = styleBox({ bgColor: { r: 1, g: 0, b: 0, a: 1 } });
  const disabled = styleBox({ bgColor: { r: 0, g: 1, b: 0, a: 1 } });
  const mirrored = styleBox({ bgColor: { r: 0, g: 0, b: 1, a: 1 } });

  it('reads the box of the draw state', () => {
    expect(pickButtonStyleBox({ normal, disabled }, 'disabled')).toBe(disabled);
  });

  // `Button::_get_current_stylebox` (`scene/gui/button.cpp:100-148`): every
  // draw-state arm reads `rtl && has_theme_stylebox("<state>_mirrored")`
  // before its plain key.
  it('prefers the <state>_mirrored key under RTL', () => {
    expect(pickButtonStyleBox({ normal, normal_mirrored: mirrored }, 'normal', true)).toBe(mirrored);
  });

  it('ignores the <state>_mirrored key under LTR', () => {
    expect(pickButtonStyleBox({ normal, normal_mirrored: mirrored }, 'normal', false)).toBe(normal);
  });

  it('falls through to the plain key under RTL when no theme sets a mirrored one', () => {
    expect(pickButtonStyleBox({ normal }, 'normal', true)).toBe(normal);
  });

  it('names the missing item when no theme sets the box of the state', () => {
    expect(() => pickButtonStyleBox({ normal }, 'disabled')).toThrow(/"disabled"/);
  });
});

describe('largestStyleBoxMargins (button.cpp:55-95)', () => {
  const sides = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const box = (contentMargin: StyleBoxFlatData['contentMargin']) => styleBox({ contentMargin });
  const small = box(sides(1, 1, 1, 1));
  const states = { normal: small, pressed: small, hover: small, disabled: small };

  it('takes the largest margin of each side over the four state boxes', () => {
    const boxes = { ...states, normal: box(sides(9, 2, 3, 4)), disabled: box(sides(5, 8, 7, 6)) };
    expect(largestStyleBoxMargins(boxes, false)).toEqual(sides(9, 8, 7, 6));
  });

  it('measures a hover_pressed box where a theme sets one (button.cpp:72-78)', () => {
    expect(largestStyleBoxMargins({ ...states, hover_pressed: box(sides(6, 6, 6, 6)) }, false).left).toBe(6);
  });

  it('reads hover_pressed_mirrored under RTL only where hover_pressed is set too (button.cpp:72-73)', () => {
    const mirrored = box(sides(7, 7, 7, 7));
    const plain = box(sides(6, 6, 6, 6));
    expect(largestStyleBoxMargins({ ...states, hover_pressed_mirrored: mirrored }, true).left).toBe(1);
    const both = { ...states, hover_pressed: plain, hover_pressed_mirrored: mirrored };
    expect(largestStyleBoxMargins(both, true).left).toBe(7);
    expect(largestStyleBoxMargins(both, false).left).toBe(6);
  });

  it('measures the <state>_mirrored boxes under RTL', () => {
    const boxes = { ...states, normal: box(sides(9, 9, 9, 9)), normal_mirrored: box(sides(4, 4, 4, 4)) };
    expect(largestStyleBoxMargins(boxes, true).left).toBe(4);
    expect(largestStyleBoxMargins(boxes, false).left).toBe(9);
  });
});

describe('tintColor', () => {
  it('multiplies a plain colour by the tint componentwise', () => {
    expect(tintColor({ r: 0.875, g: 0.875, b: 0.875, a: 0.5 }, { r: 0.5, g: 0.5, b: 0.5, a: 1 })).toEqual({
      r: 0.4375,
      g: 0.4375,
      b: 0.4375,
      a: 0.5,
    });
  });
});

describe('fitIconSize (Button::_fit_icon_size, button.cpp:469-479)', () => {
  it('leaves the size unchanged when icon_max_width is 0 (the theme default: unclamped)', () => {
    expect(fitIconSize({ x: 40, y: 20 }, 0)).toEqual({ x: 40, y: 20 });
  });

  it('leaves the size unchanged when it is already under icon_max_width', () => {
    expect(fitIconSize({ x: 10, y: 5 }, 20)).toEqual({ x: 10, y: 5 });
  });

  it('clamps width to icon_max_width and scales height to preserve aspect', () => {
    // 40x20 (2:1) clamped to max width 20 -> 20 x (20*20/40) = 20x10.
    expect(fitIconSize({ x: 40, y: 20 }, 20)).toEqual({ x: 20, y: 10 });
  });
});

// --- layoutButtonContent (button.cpp:233-456) ------------------------------

const BASE_INPUT: ButtonContentInput = {
  rectSize: { x: 120, y: 32 },
  styleMargin: { left: 4, top: 4, right: 4, bottom: 4 },
  hSeparation: 4,
  iconMaxWidth: 0,
  textAlignment: HORIZONTAL_ALIGNMENT_LEFT,
  iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
  verticalIconAlignment: VERTICAL_ALIGNMENT_CENTER,
  expandIcon: false,
  iconNaturalSize: null,
  hasText: true,
  textNaturalSize: { x: 50, y: 26 },
  isTextRtl: false,
  isClipped: false,
  internalMargin: { left: 0, right: 0 },
  rtl: false,
};

describe('layoutButtonContent: text only, no icon', () => {
  it('LEFT alignment: text starts flush at the style margin', () => {
    const { icon, text } = layoutButtonContent(BASE_INPUT);
    expect(icon).toBeNull();
    expect(text!.offset.x).toBe(4);
    expect(text!.offset.y).toBeCloseTo(3, 10);
  });

  it('CENTER alignment: text centers within the drawable box', () => {
    const { text } = layoutButtonContent({ ...BASE_INPUT, textAlignment: HORIZONTAL_ALIGNMENT_CENTER });
    // customElementSize.x = 120-4-4=112; (112-50)/2=31; +styleMargin.left(4) = 35.
    expect(text!.offset.x).toBe(35);
  });

  it('RIGHT alignment: text hugs the right edge of the drawable box', () => {
    const { text } = layoutButtonContent({ ...BASE_INPUT, textAlignment: HORIZONTAL_ALIGNMENT_RIGHT });
    // 112-50=62; +4 = 66.
    expect(text!.offset.x).toBe(66);
  });

  it('FILL places right-to-left text at the right edge of a left-to-right button', () => {
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      textAlignment: HORIZONTAL_ALIGNMENT_FILL,
      isTextRtl: true,
    });
    expect(text!.offset.x).toBe(66);
  });

  it('returns text: null when hasText is false', () => {
    const { text } = layoutButtonContent({ ...BASE_INPUT, hasText: false, textNaturalSize: { x: 0, y: 0 } });
    expect(text).toBeNull();
  });
});

/**
 * `button.cpp:437-441` sets the paragraph width to
 * `Math::ceil(MAX(1.0f, drawable_size_remained.width))`, and every arm measures
 * against it (`text_paragraph.cpp:887-922`). Only CENTER adds
 * `(drawable - text_buf_width) / 2`, and stops shifting once the line overflows (`:902`).
 */
describe('layoutButtonContent: the paragraph box the alignment measures against', () => {
  it('CENTER floors its own half (text_paragraph.cpp:904)', () => {
    // drawable 112, text_buf_width 112, length 51: floor(61/2) = 30, not 30.5.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
      textNaturalSize: { x: 51, y: 26 },
    });
    expect(text!.offset.x).toBe(34);
  });

  it('CENTER measures against the CEILED width and keeps the box offset that ceiling leaves (button.cpp:437,439)', () => {
    // drawable 112.5 -> text_buf_width 113; box offset (112.5 - 113)/2 = -0.25;
    // paragraph shift floor((113 - 50)/2) = 31. 4 - 0.25 + 31 = 34.75.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rectSize: { x: 120.5, y: 32 },
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
    });
    expect(text!.offset.x).toBeCloseTo(34.75, 10);
  });

  it('CENTER does not shift an OVERFLOWING left-to-right line at all (text_paragraph.cpp:902)', () => {
    // length 200 > text_buf_width 112, so the centring arm is skipped. Only the style margin is left.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
      textNaturalSize: { x: 200, y: 26 },
    });
    expect(text!.offset.x).toBe(4);
  });

  it('CENTER ends an OVERFLOWING right-to-left line at the trailing edge (text_paragraph.cpp:908-910)', () => {
    // 112 - 200 = -88, after the style margin 4.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
      textNaturalSize: { x: 200, y: 26 },
      isTextRtl: true,
    });
    expect(text!.offset.x).toBe(-84);
  });

  it('RIGHT hugs the CEILED width, not the raw drawable (text_paragraph.cpp:916-922)', () => {
    // drawable 112.5 -> text_buf_width 113; 113 - 50 = 63; + style margin 4.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rectSize: { x: 120.5, y: 32 },
      textAlignment: HORIZONTAL_ALIGNMENT_RIGHT,
    });
    expect(text!.offset.x).toBeCloseTo(67, 10);
  });

  it('a box with no drawable width left still lays out against MAX(1, ...) (button.cpp:437)', () => {
    // rect 8 wide, margins 4+4 -> drawable 0 -> text_buf_width 1. The label
    // overflows it, so CENTER contributes only the box offset (0 - 1)/2.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rectSize: { x: 8, y: 32 },
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
    });
    expect(text!.offset.x).toBeCloseTo(3.5, 10);
  });

  it('LEFT is untouched by all of it: the source adds nothing for it', () => {
    const { text } = layoutButtonContent({ ...BASE_INPUT, rectSize: { x: 120.5, y: 32 } });
    expect(text!.offset.x).toBe(4);
  });
});

describe('layoutButtonContent: icon + text, horizontal icon_alignment', () => {
  const WITH_ICON: ButtonContentInput = {
    ...BASE_INPUT,
    iconNaturalSize: { x: 16, y: 16 },
    textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
  };

  it('icon LEFT: reserves icon+h_separation width, text shifts right and centers in the remainder', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_LEFT });
    expect(icon).toEqual({ rect: { x: 4, y: 8, w: 16, h: 16 } });
    // drawableWidth = 112-(16+4)=92; textOffsetX = 4 + (112-92)=24; + (92-50)/2=21 -> 45.
    expect(text!.offset.x).toBe(45);
  });

  it('icon RIGHT: reserves the SAME width but does NOT shift text past it (Button only special-cases LEFT)', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_RIGHT });
    expect(icon).toEqual({ rect: { x: 100, y: 8, w: 16, h: 16 } });
    // drawableWidth = 92 (same reservation); textOffsetX = 4 + (92-50)/2=21 -> 25.
    expect(text!.offset.x).toBe(25);
  });

  it('icon CENTER: no width reservation at all: text lays out exactly as if there were no icon', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_CENTER });
    // iconX = 4 + (112-16)/2 = 52.
    expect(icon).toEqual({ rect: { x: 52, y: 8, w: 16, h: 16 } });
    expect(text!.offset.x).toBe(35); // identical to the no-icon CENTER case above
  });
});

/**
 * `_internal_margin` (`button.cpp:247-259`): the width a derived class reserves for its own element,
 * plus `h_separation` once it is above zero, comes off the box before the icon and text lay out in it.
 * The numbers: 120 wide, style margin 4 a side, 16 px reserved and `h_separation` 4, so the reservation
 * is 20 and the custom element is 120 - 8 - 20 = 92.
 */
describe('layoutButtonContent: an internal margin reserved by a derived class', () => {
  const WITH_ICON: ButtonContentInput = {
    ...BASE_INPUT,
    iconNaturalSize: { x: 16, y: 16 },
    textAlignment: HORIZONTAL_ALIGNMENT_LEFT,
  };
  const LEFT_RESERVED = { left: 16, right: 0 };
  const RIGHT_RESERVED = { left: 0, right: 16 };

  it('starts a LEFT icon past the left reservation and its separation (button.cpp:374-381)', () => {
    const { icon, labelBox } = layoutButtonContent({ ...WITH_ICON, internalMargin: LEFT_RESERVED });
    // x = 4 + 20; the label starts past the icon and its separation: 4 + 20 + 20 = 44, 92 - 20 = 72 wide.
    expect(icon).toEqual({ rect: { x: 24, y: 8, w: 16, h: 16 } });
    expect(labelBox).toMatchObject({ leftPx: 44, widthPx: 72 });
  });

  it('ends a RIGHT icon before the right reservation and its separation (button.cpp:385-387)', () => {
    const { icon, labelBox } = layoutButtonContent({
      ...WITH_ICON,
      iconAlignment: HORIZONTAL_ALIGNMENT_RIGHT,
      internalMargin: RIGHT_RESERVED,
    });
    // x = 120 - 4 - 20 - 16 = 80; the label stays at the left margin, 92 - 20 = 72 wide.
    expect(icon).toEqual({ rect: { x: 80, y: 8, w: 16, h: 16 } });
    expect(labelBox).toMatchObject({ leftPx: 4, widthPx: 72 });
  });

  it('centres a CENTER icon in what the reservation leaves, and keeps the label box whole (button.cpp:374-381)', () => {
    const { icon, labelBox } = layoutButtonContent({
      ...WITH_ICON,
      iconAlignment: HORIZONTAL_ALIGNMENT_CENTER,
      internalMargin: LEFT_RESERVED,
    });
    // x = (92 - 16) / 2 + 4 + 20 = 62.
    expect(icon).toEqual({ rect: { x: 62, y: 8, w: 16, h: 16 } });
    expect(labelBox).toMatchObject({ leftPx: 24, widthPx: 92 });
  });

  it('adds no separation for a reservation of zero (button.cpp:247-259)', () => {
    const { icon } = layoutButtonContent({ ...WITH_ICON, internalMargin: { left: 0, right: 0 } });
    expect(icon).toEqual({ rect: { x: 4, y: 8, w: 16, h: 16 } });
  });

  it('sizes an expanded icon against the box the reservation leaves (button.cpp:333-355)', () => {
    const { icon } = layoutButtonContent({
      ...WITH_ICON,
      hasText: false,
      textNaturalSize: { x: 0, y: 0 },
      iconAlignment: HORIZONTAL_ALIGNMENT_CENTER,
      expandIcon: true,
      rectSize: { x: 60, y: 32 },
      internalMargin: LEFT_RESERVED,
    });
    // The box is 60 - 8 - 20 = 32 wide and 24 high: the icon grows to 24 and sits at 4 + 20 + (32 - 24) / 2.
    expect(icon).toEqual({ rect: { x: 28, y: 4, w: 24, h: 24 } });
  });
});

describe('layoutButtonContent: vertical_icon_alignment', () => {
  const WITH_ICON: ButtonContentInput = {
    ...BASE_INPUT,
    iconNaturalSize: { x: 16, y: 16 },
    iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
    textAlignment: HORIZONTAL_ALIGNMENT_LEFT,
  };

  it('TOP: icon sits at the style margin; text is pushed down by the reserved icon height', () => {
    const { icon, text } = layoutButtonContent({
      ...WITH_ICON,
      verticalIconAlignment: VERTICAL_ALIGNMENT_TOP,
    });
    expect(icon).toEqual({ rect: { x: 4, y: 4, w: 16, h: 16 } });
    // drawableHeight = 24-16=8; base y=(8-26)/2+4=-5; TOP adds (24-8)=16 -> 11; + origin.
    expect(text!.offset.y).toBeCloseTo(11, 10);
  });

  it('BOTTOM: icon sits flush at the bottom; text does NOT get the extra TOP-only shift', () => {
    const { icon, text } = layoutButtonContent({
      ...WITH_ICON,
      verticalIconAlignment: VERTICAL_ALIGNMENT_BOTTOM,
    });
    expect(icon).toEqual({ rect: { x: 4, y: 12, w: 16, h: 16 } });
    // Same reduced drawableHeight (8) and base y (-5), but no TOP bonus shift.
    expect(text!.offset.y).toBeCloseTo(-5, 10);
  });
});

describe('layoutButtonContent: vertical centring floors like the per-glyph Math::floor(cpos.y) (text_server_adv.cpp:4083)', () => {
  it('floors a half-pixel centring remainder DOWN, matching a 32px Button around 23px-tall SemiBold text', () => {
    // drawableHeight = 32-4-4=24; (24-23)/2=0.5; +styleMargin.top(4)=4.5 -> floor 4.
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rectSize: { x: 120, y: 32 },
      textNaturalSize: { x: 50, y: 23 },
    });
    expect(text!.offset.y).toBe(4);
  });
});

describe('layoutButtonContent: expand_icon', () => {
  it('scales the icon to fill the remaining box height, preserving aspect, when it fits within the remaining width', () => {
    const { icon } = layoutButtonContent({
      ...BASE_INPUT,
      expandIcon: true,
      iconNaturalSize: { x: 32, y: 16 }, // 2:1
      iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
      verticalIconAlignment: VERTICAL_ALIGNMENT_CENTER,
    });
    // w=112-(50+4)=58; h=24 (vertical CENTER, not reduced); iw=32*24/16=48 (<=58, no width clamp).
    expect(icon).toEqual({ rect: { x: 4, y: 4, w: 48, h: 24 } });
  });

  it('clamps to the remaining WIDTH instead when the height-driven size would overflow it', () => {
    const { icon } = layoutButtonContent({
      ...BASE_INPUT,
      expandIcon: true,
      iconNaturalSize: { x: 100, y: 16 }, // very wide
      iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
      verticalIconAlignment: VERTICAL_ALIGNMENT_CENTER,
    });
    // w=58, h=24; iw=100*24/16=150 > 58 -> iw=58, ih=16*58/100=9.28 -> round 9.
    // iconY (vertical CENTER) = 4 + (24-9)/2 = 4+7.5=11.5 -> floor 11.
    expect(icon).toEqual({ rect: { x: 4, y: 11, w: 58, h: 9 } });
  });
});

describe('layoutButtonContent: expand_icon under a clipped label', () => {
  it('leaves the text out of the icon width, as `!is_clipped` skips the subtraction (button.cpp:345)', () => {
    const { icon } = layoutButtonContent({
      ...BASE_INPUT,
      expandIcon: true,
      isClipped: true,
      iconNaturalSize: { x: 100, y: 16 },
    });
    // w=112, h=24; iw=150 > 112 -> iw=112, ih=16*112/100=17.92 -> round 18.
    expect(icon).toEqual({ rect: { x: 4, y: 7, w: 112, h: 18 } });
  });
});

describe('layoutButtonContent: expand_icon with no room left', () => {
  it('draws no icon but still takes its negative size off the text box (button.cpp:349-405)', () => {
    // 56x62, margins 10/8, text 36x30: w=36-(36+4)=-4, h=46-30=16; iw=16>w -> iw=ih=-4.
    const { icon, drawableSize } = layoutButtonContent({
      ...BASE_INPUT,
      rectSize: { x: 56, y: 62 },
      styleMargin: { left: 10, top: 8, right: 10, bottom: 8 },
      textNaturalSize: { x: 36, y: 30 },
      expandIcon: true,
      iconNaturalSize: { x: 24, y: 24 },
      verticalIconAlignment: VERTICAL_ALIGNMENT_TOP,
    });
    expect(icon).toBeNull();
    expect(drawableSize).toEqual({ x: 36, y: 50 });
  });
});

describe('layoutButtonContent: an icon with no area to draw', () => {
  const input = {
    ...BASE_INPUT,
    rectSize: { x: 56, y: 62 },
    styleMargin: { left: 10, top: 8, right: 10, bottom: 8 },
    textNaturalSize: { x: 36, y: 30 },
    iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
  };

  it('draws no icon at exactly zero room, and the text box keeps zero width (button.cpp:349-405)', () => {
    // The box is 20 wide inside 10/10 margins and the text has no width, so w = 0 and iw = ih = 0.
    const { icon, drawableSize } = layoutButtonContent({
      ...input,
      textNaturalSize: { x: 0, y: 30 },
      hasText: true,
      hSeparation: 0,
      expandIcon: true,
      iconNaturalSize: { x: 24, y: 24 },
      verticalIconAlignment: VERTICAL_ALIGNMENT_TOP,
      rectSize: { x: 20, y: 46 },
    });
    expect(icon).toBeNull();
    expect(drawableSize.x).toBe(0);
  });

  it.each([
    [{ x: 0, y: 0 }, 28],
    [{ x: 0, y: 30 }, 28],
    [{ x: 6, y: 0 }, 34],
  ])(
    'takes a %o icon and the separation off the text box (button.cpp:414-417)',
    (iconNaturalSize, leftPx) => {
      const { text, drawableSize } = layoutButtonContent({
        ...BASE_INPUT,
        hSeparation: 24,
        iconNaturalSize,
      });
      expect(text!.boxLeftPx).toBe(leftPx);
      expect(drawableSize.x).toBe(120 - 4 - leftPx);
    }
  );

  it('draws no icon without a width (button.cpp:369)', () => {
    expect(layoutButtonContent({ ...BASE_INPUT, iconNaturalSize: { x: 0, y: 30 } }).icon).toBeNull();
  });

  it.each([
    [{ x: 0, y: 30 }, 0, 24],
    [{ x: 30, y: 0 }, 38, 0],
  ])('fits a %o icon to its box under expand_icon (button.cpp:352-363)', (iconNaturalSize, width, height) => {
    const { icon, drawableSize } = layoutButtonContent({
      ...BASE_INPUT,
      hSeparation: 24,
      expandIcon: true,
      iconNaturalSize,
    });
    expect(icon?.rect ?? null).toEqual(width > 0 ? { x: 4, y: 16, w: width, h: height } : null);
    expect(drawableSize.x).toBe(112 - 24 - width);
  });

  it('keeps a 1x0 icon (100x1 clamped by icon_max_width 1) and takes its width and the separation off the text box', () => {
    const { icon, drawableSize } = layoutButtonContent({
      ...input,
      iconMaxWidth: 1,
      iconNaturalSize: { x: 100, y: 1 },
    });
    expect(icon!.rect.w).toBe(1);
    expect(drawableSize.x).toBe(36 - 1 - 4);
  });
});

describe('layoutButtonContent: icon_max_width clamps the FINAL icon size', () => {
  it('clamps a non-expanding icon before it is positioned', () => {
    const { icon } = layoutButtonContent({
      ...BASE_INPUT,
      iconMaxWidth: 20,
      iconNaturalSize: { x: 40, y: 20 },
      iconAlignment: HORIZONTAL_ALIGNMENT_LEFT,
    });
    // fitIconSize(40x20, 20) = 20x10.
    expect(icon).toEqual({ rect: { x: 4, y: 11, w: 20, h: 10 } });
  });
});

describe('layoutButtonContent: no icon at all', () => {
  it('returns icon: null and leaves text layout exactly as the no-icon case', () => {
    const { icon, text } = layoutButtonContent({ ...BASE_INPUT, iconNaturalSize: null });
    expect(icon).toBeNull();
    expect(text!.offset.x).toBe(4);
  });
});

// button.cpp:369,415
describe('layoutButtonContent: an icon of zero or negative size', () => {
  it('draws no icon of size 0 and still moves the text by the separation', () => {
    const { icon, text } = layoutButtonContent({ ...BASE_INPUT, iconNaturalSize: { x: 0, y: 0 } });
    expect(icon).toBeNull();
    expect(text!.offset.x).toBe(8);
  });

  it('moves the text back by a negative width, which draws no icon', () => {
    const { icon, text } = layoutButtonContent({ ...BASE_INPUT, iconNaturalSize: { x: -48, y: 32 } });
    expect(icon).toBeNull();
    expect(text!.offset.x).toBe(4 - 48 + 4);
  });

  it('keeps the signed height of an icon that is wider than zero', () => {
    const { icon } = layoutButtonContent({ ...BASE_INPUT, iconNaturalSize: { x: 48, y: -32 } });
    // iconY = 4 + (24 + 32) / 2 = 32.
    expect(icon).toEqual({ rect: { x: 4, y: 32, w: 48, h: -32 } });
  });

  it('draws no text beside an expanded icon of size 0x0, whose width is NaN (button.cpp:355)', () => {
    const facts = { ...BASE_INPUT, iconNaturalSize: { x: 0, y: 0 }, expandIcon: true };
    expect(layoutButtonContent(facts)).toMatchObject({ icon: null, text: null, labelBox: null });
    const centred = layoutButtonContent({ ...facts, iconAlignment: HORIZONTAL_ALIGNMENT_CENTER });
    expect(centred.text!.offset.x).toBe(4);
  });

  it('draws no text beside an expanded icon whose height is infinite (button.cpp:359-361)', () => {
    const layout = layoutButtonContent({
      ...BASE_INPUT,
      iconNaturalSize: { x: 0, y: 32 },
      expandIcon: true,
      textNaturalSize: { x: BASE_INPUT.rectSize.x * 2, y: 10 },
      verticalIconAlignment: VERTICAL_ALIGNMENT_TOP,
    });
    expect(layout).toMatchObject({ icon: null, text: null });
  });

  it('rounds a negative half away from zero, as `Vector2::round` does (button.cpp:366)', () => {
    const facts = { ...BASE_INPUT, iconNaturalSize: { x: 48, y: -30 }, iconMaxWidth: 20 };
    expect(layoutButtonContent(facts).icon!.rect).toMatchObject({ w: 20, h: -13 });
  });
});

/**
 * `Button::_notification` swaps LEFT and RIGHT for icon and text under RTL
 * (`scene/gui/button.cpp:262-276`), and CENTER never moves. The rest (`:277-456`)
 * reads only the swapped values, so the expected pixels are the LTR ones of the
 * opposite alignment.
 */
describe('layoutButtonContent: RTL swaps the text alignment side', () => {
  it('lays LEFT-aligned text out at the RIGHT edge of the drawable box', () => {
    const { text } = layoutButtonContent({ ...BASE_INPUT, rtl: true });
    // align_rtl_checked = RIGHT: 4 (style margin) + (112 - 50) = 66.
    expect(text!.offset.x).toBe(66);
  });

  it('lays RIGHT-aligned text out flush at the style margin', () => {
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rtl: true,
      textAlignment: HORIZONTAL_ALIGNMENT_RIGHT,
    });
    expect(text!.offset.x).toBe(4);
  });

  it('leaves CENTER-aligned text where LTR puts it', () => {
    const { text } = layoutButtonContent({
      ...BASE_INPUT,
      rtl: true,
      textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
    });
    expect(text!.offset.x).toBe(35);
  });
});

describe('layoutButtonContent: RTL swaps the icon side', () => {
  const WITH_ICON: ButtonContentInput = {
    ...BASE_INPUT,
    rtl: true,
    iconNaturalSize: { x: 16, y: 16 },
    textAlignment: HORIZONTAL_ALIGNMENT_CENTER,
  };

  it('draws a LEFT icon at the right edge, and stops shifting the text past it', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_LEFT });
    // icon_align_rtl_checked = RIGHT: x = 120 - 4 - 16 = 100; y = 4 + (24-16)/2 = 8.
    expect(icon).toEqual({ rect: { x: 100, y: 8, w: 16, h: 16 } });
    // drawableWidth = 112-(16+4)=92; the LEFT-icon shift (`:449`) no longer applies: 4 + (92-50)/2 = 25.
    expect(text!.offset.x).toBe(25);
  });

  it('draws a RIGHT icon at the left edge, and shifts the text past it', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_RIGHT });
    // icon_align_rtl_checked = LEFT: x = style margin 4.
    expect(icon).toEqual({ rect: { x: 4, y: 8, w: 16, h: 16 } });
    // 4 + (112-92) + (92-50)/2 = 4 + 20 + 21 = 45.
    expect(text!.offset.x).toBe(45);
  });

  it('leaves a CENTER icon, and the text beside it, exactly where LTR puts them', () => {
    const { icon, text } = layoutButtonContent({ ...WITH_ICON, iconAlignment: HORIZONTAL_ALIGNMENT_CENTER });
    expect(icon).toEqual({ rect: { x: 52, y: 8, w: 16, h: 16 } });
    expect(text!.offset.x).toBe(35);
  });
});

/** `a`..`j` and `klmno`, each glyph a 10 px advance at pen x 0, 10, 20, and so on. */
function lineOf(text: string): TextLineLayout {
  const glyphs = [...text].map((char, index) => ({
    char,
    x: index * 10,
    advance: 10,
    glyph: null,
    fontSizePx: 10,
    fontMetrics: OPEN_SANS_FONT_METRICS,
  }));
  return { text, glyphs, widthPx: glyphs.length * 10, paragraphIndex: 0, ascentPx: 15, descentPx: 5 };
}

describe('wrapButtonLabel: one shaping wrapped at each width', () => {
  const label = shapeButtonLabel('Press this button', {
    fontSizePx: 16,
    fontMetrics: OPEN_SANS_FONT_METRICS,
  });
  const linesAt = (props: Parameters<typeof wrapButtonLabel>[1], widthPx: number) =>
    wrapButtonLabel(label, props, widthPx).lines.length;

  it('wraps at the width in each wrap mode', () => {
    expect(linesAt({ autowrapMode: AutowrapMode.AUTOWRAP_WORD }, 60)).toBe(3);
    expect(linesAt({ autowrapMode: AutowrapMode.AUTOWRAP_WORD }, 400)).toBe(1);
  });

  it('keeps one line at a width of 0, and without a wrap mode', () => {
    expect(linesAt({ autowrapMode: AutowrapMode.AUTOWRAP_WORD }, 0)).toBe(1);
    expect(linesAt({}, 60)).toBe(1);
  });

  // `button.cpp:560`
  it('trims the end spaces of a line alone, unless autowrap_trim_flags says more', () => {
    const spaced = shapeButtonLabel('a\n  b', { fontSizePx: 16, fontMetrics: OPEN_SANS_FONT_METRICS });
    const secondWidthPx = (autowrapTrimFlags?: number) =>
      wrapButtonLabel(spaced, { autowrapTrimFlags }, 0).lines[1]!.widthPx;
    const START_AND_END = LineBreakFlag.TRIM_START_EDGE_SPACES | LineBreakFlag.TRIM_END_EDGE_SPACES;
    expect(secondWidthPx()).toBeGreaterThan(secondWidthPx(START_AND_END));
  });
});

describe('buttonDrawnLabel: each line cut to the paragraph box as TextParagraph::draw cuts it', () => {
  const WIDE = lineOf('abcdefghij');

  it('LEFT keeps the leading glyphs that fit the box', () => {
    const [drawn] = buttonDrawnLabel([WIDE], 35, HORIZONTAL_ALIGNMENT_LEFT);
    expect(drawn!.line.text).toBe('abc');
    expect(drawn!.offsetXPx).toBe(0);
  });

  it('CENTER starts an overflowing line at the box edge, so it cuts as LEFT does', () => {
    const [drawn] = buttonDrawnLabel([WIDE], 35, HORIZONTAL_ALIGNMENT_CENTER);
    expect(drawn!.line.text).toBe('abc');
    expect(drawn!.offsetXPx).toBe(0);
  });

  it('CENTER keeps the ceiling leftover of a fractional box as the line offset', () => {
    const [drawn] = buttonDrawnLabel([WIDE], 34.5, HORIZONTAL_ALIGNMENT_CENTER);
    expect(drawn!.offsetXPx).toBe(-0.25);
  });

  it('RIGHT keeps the trailing glyphs, placed at the trailing edge', () => {
    const [drawn] = buttonDrawnLabel([WIDE], 35, HORIZONTAL_ALIGNMENT_RIGHT);
    expect(drawn!.line.text).toBe('hij');
    expect(drawn!.offsetXPx).toBe(-65);
  });

  it('FILL places an inferred right-to-left line at the right edge', () => {
    const line = { ...lineOf('שלום'), isRtl: true };
    const [drawn] = buttonDrawnLabel([line], 100, HORIZONTAL_ALIGNMENT_FILL);
    expect(drawn!.offsetXPx).toBe(60);
  });

  it('returns a line that fits whole, centred by a floored half of the slack', () => {
    const line = lineOf('abc');
    const [drawn] = buttonDrawnLabel([line], 45, HORIZONTAL_ALIGNMENT_CENTER);
    expect(drawn!.line).toBe(line);
    expect(drawn!.offsetXPx).toBe(7);
  });

  it('cuts each line of a wrapped label on its own', () => {
    const drawn = buttonDrawnLabel([lineOf('abcdef'), lineOf('gh')], 35, HORIZONTAL_ALIGNMENT_LEFT);
    expect(drawn.map((entry) => entry.line.text)).toEqual(['abc', 'gh']);
  });
});

/** The label width of a text-only minimum size: no style margin, icon or separation adds to it. */
const labelWidthKept = (props: Parameters<typeof buttonContentMinimumSize>[2]) =>
  buttonContentMinimumSize(
    { ...BASE_INPUT, styleMargin: { left: 0, top: 0, right: 0, bottom: 0 } },
    { widthPx: 40.2, heightPx: 20, fontHeightPx: 20 } as TextLayoutResult,
    props
  ).x;

describe('buttonContentMinimumSize: the label width a minimum size keeps (button.cpp:493-495)', () => {
  it('keeps the measured width, ceiled, with no clipping property', () => {
    expect(labelWidthKept({})).toBe(41);
  });

  it('drops the width under clip_text', () => {
    expect(labelWidthKept({ clipText: true })).toBe(0);
  });

  it.each([
    OverrunBehavior.OVERRUN_TRIM_CHAR,
    OverrunBehavior.OVERRUN_TRIM_WORD,
    OverrunBehavior.OVERRUN_TRIM_ELLIPSIS,
    OverrunBehavior.OVERRUN_TRIM_WORD_ELLIPSIS,
    OverrunBehavior.OVERRUN_TRIM_ELLIPSIS_FORCE,
    OverrunBehavior.OVERRUN_TRIM_WORD_ELLIPSIS_FORCE,
  ])('drops the width under text_overrun_behavior %i', (overrunBehavior) => {
    expect(labelWidthKept({ overrunBehavior })).toBe(0);
  });

  it('keeps the width under OVERRUN_NO_TRIMMING', () => {
    expect(labelWidthKept({ overrunBehavior: OverrunBehavior.OVERRUN_NO_TRIMMING })).toBe(41);
  });
});

describe('trimButtonLabel: the label trimmed to its paragraph box (button.cpp:428-432, text_paragraph.cpp:286-293)', () => {
  const FONT_SIZE_PX = 16;
  const UNWRAPPED = { isWrapped: false, fontSizePx: FONT_SIZE_PX };

  function shaped(
    text: string,
    boxWidthPx = 0,
    autowrapMode: EnumValue<typeof AutowrapMode> = AutowrapMode.AUTOWRAP_OFF
  ) {
    return shapeText(text, {
      fontSizePx: FONT_SIZE_PX,
      boxWidthPx,
      autowrapMode,
      lineSpacingPx: 0,
      fontMetrics: OPEN_SANS_FONT_METRICS,
    });
  }

  it('trims a line wider than the box', () => {
    const layout = shaped('alpha bravo charlie');
    const trimmed = trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, 60, UNWRAPPED);
    expect(trimmed.lines[0]!.widthPx).toBeLessThanOrEqual(60);
    expect(visualChars(trimmed.lines[0]!).length).toBeLessThan(visualChars(layout.lines[0]!).length);
  });

  it('keeps a line that fits', () => {
    const layout = shaped('alpha');
    expect(trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, 200, UNWRAPPED)).toBe(layout);
  });

  it('keeps every line of a wrapped label', () => {
    const layout = shaped('alpha bravo charlie', 40, AutowrapMode.AUTOWRAP_WORD);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(
      trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, 40, { ...UNWRAPPED, isWrapped: true })
    ).toBe(layout);
  });

  it('keeps the label under OVERRUN_NO_TRIMMING', () => {
    const layout = shaped('alpha bravo charlie');
    expect(trimButtonLabel(layout, OverrunBehavior.OVERRUN_NO_TRIMMING, 60, UNWRAPPED)).toBe(layout);
  });

  it('trims at the ceiled box width, with a floor of 1 px', () => {
    const layout = shaped('alpha bravo charlie');
    const atCeil = trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, 59.2, UNWRAPPED);
    expect(atCeil.lines[0]).toEqual(
      trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, 60, UNWRAPPED).lines[0]
    );
    expect(trimButtonLabel(layout, OverrunBehavior.OVERRUN_TRIM_CHAR, -5, UNWRAPPED).lines[0]!.widthPx).toBe(
      0
    );
  });
});

describe('buttonContentMinimumSize: the text and icon terms (button.cpp:492-523)', () => {
  const left = HORIZONTAL_ALIGNMENT_LEFT;
  const center = HORIZONTAL_ALIGNMENT_CENTER;
  /** The content size of a label `textSize` big whose font is `fontHeightPx` tall, beside an icon of `iconNaturalSize`. */
  const contentSize = (facts: Partial<ButtonContentInput>, textSize = { x: 50, y: 20 }, fontHeightPx = 20) =>
    buttonContentMinimumSize(
      { ...BASE_INPUT, ...facts },
      { widthPx: textSize.x, heightPx: textSize.y, linePitchPx: 20, fontHeightPx } as TextLayoutResult,
      {}
    );

  it('adds a side icon and the separation to the text width and floors the height on the icon', () => {
    expect(contentSize({ iconNaturalSize: { x: 16, y: 24 }, iconAlignment: left })).toEqual({ x: 70, y: 24 });
  });

  // The sizes Godot 4.6.3 gives a Button with the text "Button", less its 8 px of margins.
  it.each([
    [{ x: 0, y: 0 }, VERTICAL_ALIGNMENT_CENTER, { x: 78, y: 23 }],
    [{ x: 0, y: 0 }, VERTICAL_ALIGNMENT_TOP, { x: 78, y: 46 }],
    [{ x: 0, y: 30 }, VERTICAL_ALIGNMENT_CENTER, { x: 78, y: 30 }],
    [{ x: 0, y: 30 }, VERTICAL_ALIGNMENT_TOP, { x: 78, y: 76 }],
    [{ x: 30, y: 0 }, VERTICAL_ALIGNMENT_CENTER, { x: 108, y: 23 }],
    [{ x: 30, y: 0 }, VERTICAL_ALIGNMENT_TOP, { x: 108, y: 46 }],
  ])('counts the separation of a %o icon at vertical alignment %i', (iconNaturalSize, vertical, expected) => {
    const facts = { iconNaturalSize, verticalIconAlignment: vertical, iconAlignment: left, hSeparation: 24 };
    expect(contentSize(facts, { x: 54, y: 23 }, 23)).toEqual(expected);
  });

  it('takes the wider of the text and a centred icon', () => {
    expect(contentSize({ iconNaturalSize: { x: 80, y: 16 }, iconAlignment: center })).toEqual({
      x: 80,
      y: 20,
    });
  });

  // `Button.get_minimum_size()` in Godot 4.6.3 less its margins, for a 19x21 label of a 16 px high font.
  it.each([
    [{ x: 0, y: 0 }, [23, 21], [19, 21], 37],
    [{ x: -48, y: 32 }, [-25, 32], [19, 32], 69],
    [{ x: 48, y: -32 }, [71, 21], [48, 21], 5],
    [{ x: -48, y: -32 }, [-25, 21], [19, 21], 5],
  ])('counts the signed size of a %o icon', (iconNaturalSize, side, centred, topHeight) => {
    const size = (facts: Partial<ButtonContentInput>) => {
      const { x, y } = contentSize({ iconNaturalSize, ...facts }, { x: 19, y: 21 }, 16);
      return [x, y];
    };
    expect(size({ iconAlignment: left })).toEqual(side);
    expect(size({ iconAlignment: center })).toEqual(centred);
    expect(size({ verticalIconAlignment: VERTICAL_ALIGNMENT_TOP })[1]).toBe(topHeight);
  });

  it('is the text alone without an icon', () => {
    expect(contentSize({ iconNaturalSize: null })).toEqual({ x: 50, y: 20 });
  });

  it('stacks a TOP icon between the whole paragraph and ONE more line height (button.cpp:497-502,517-521)', () => {
    const size = contentSize(
      { iconNaturalSize: { x: 16, y: 16 }, verticalIconAlignment: VERTICAL_ALIGNMENT_TOP },
      { x: 50, y: 60 }
    );
    // 60 (three rows) + 16 (icon) + 20 (one line, `font->get_height`), not another 60.
    expect(size.y).toBe(96);
  });

  it('floors a CENTRED icon on the line height too, so a one-row paragraph never drops below it', () => {
    expect(contentSize({ iconNaturalSize: null }, { x: 50, y: 10 }).y).toBe(20);
  });

  it('floors on the tallest face of the fallback chain, `Font::get_height` (font.cpp:210-220)', () => {
    expect(contentSize({ iconNaturalSize: null }, { x: 50, y: 20 }, 32).y).toBe(32);
  });
});
