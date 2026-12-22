/**
 * SpinBox native solver against Godot 4.6.3: `SpinBox::get_minimum_size` (`spin_box.cpp:82-86`),
 * `_compute_sizes` (`:382-411`), `_update_text` (`:88-114`), `_update_buttons_state_for_current_value`
 * (`:635-645`) and `Math::step_decimals`/`String::num` (`core/math/math_funcs.cpp:61-85`,
 * `core/string/ustring.cpp:1405-1481`).
 */
import { describe, expect, it } from 'vitest';
import type { SolveNode, ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { createSolveContext } from '../../../../r3f/controls/native/controlRectSolver';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import type { SpinBoxProperties } from './types';
import {
  builtSpinBoxIconRequests,
  spinBoxArrowIcon,
  spinBoxArrowSize,
  spinBoxIconRect,
  spinBoxLayout,
  spinBoxUpButtonState,
  spinBoxDownButtonState,
  spinBoxIconColor,
  spinBoxMinimumSize,
  spinBoxTextureSlots,
  spinBoxUpdownSize,
} from './nativeSolver';
import { controlProps } from '../control/testing/controlProps';
import type { ThemeResource } from '../../../../resources/styles/theme/types';
import type { TscnInternalResource } from '../../../../parser/types';
import '../lineedit/index.r3f';
import { internalControlsOf } from '../../../../r3f/controls/native/internalControls';
import type { LineEditProperties } from '../lineedit/types';

// At font size 16 with no theme in the chain: 'W' advances 1936*(16/2048) = 15.125
// (`openSansMetrics.ts`'s hmtx), and the line is ceil(2189*16/2048) + ceil(600*16/2048) = 23 with
// no `line_spacing`, as in LineEdit's solver. LineEdit's content margin is `round(4*scale)`, 4px.
const W_ADVANCE = 1936 * (16 / 2048);
const FONT_HEIGHT = 23;

function node(props: Partial<SpinBoxProperties> = {}, overrides: Partial<SolveNode> = {}): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: 'S',
    node: controlNode('S', 'SpinBox', { name: 'S', ...props }),
    ...overrides,
  });
}

/** A SpinBox with `theme_override_constants` of `constants`. */
function withConstants(constants: Record<string, number>, overrides: Partial<SolveNode> = {}): SolveNode {
  return node({}, { ...overrides, constants });
}

/** Up and down icons `width` wide. */
function iconsOfWidth(width: number): Pick<SolveNode, 'textureSlots'> {
  return { textureSlots: { up: { x: width, y: 8 }, down: { x: width, y: 8 } } };
}

/** The text `_update_text` writes into the field of a SpinBox with `props`, in `locale` (`spin_box.cpp:88-114`). */
function fieldText(props: Partial<SpinBoxProperties>, locale = ''): string {
  const [field] = internalControlsOf({ ...node(props), locale }, nativeTheme(1));
  return (field!.node.node.properties as LineEditProperties).text ?? '';
}

function ctx(withMeasurer = true): SolveContext {
  return createSolveContext(nativeTheme(1), withMeasurer ? measureText : null);
}

describe('spinBoxLayout', () => {
  const LTR = node();
  const RTL = node({}, { rtl: true });

  it('splits the field from the buttons block, LTR (happy path)', () => {
    const layout = spinBoxLayout(LTR, { x: 100, y: 30 }, 1);
    expect(layout.fieldRect).toEqual({ x: 0, y: 0, w: 82, h: 30 });
    expect(layout.upRect).toEqual({ x: 84, y: 0, w: 16, h: 15 });
    expect(layout.downRect).toEqual({ x: 84, y: 15, w: 16, h: 15 });
    expect(layout.fieldAndButtonsSeparatorRect).toEqual({ x: 82, y: 0, w: 2, h: 30 });
  });

  it('widens the buttons block to an icon wider than buttons_width (spin_box.cpp:391)', () => {
    const wide = node({}, iconsOfWidth(30));
    expect(spinBoxLayout(wide, { x: 100, y: 30 }, 1).fieldRect.w).toBe(100 - 30 - 2);
  });

  it.each([
    'updown',
    'up',
    'up_hover',
    'up_pressed',
    'up_disabled',
    'down',
    'down_hover',
    'down_pressed',
    'down_disabled',
  ])('takes the width of the widest icon, %s included (spin_box.cpp:413-427)', (name) => {
    const wide = node({}, { textureSlots: { [name]: { x: 30, y: 8 } } });
    expect(spinBoxLayout(wide, { x: 100, y: 30 }, 1).downRect.w).toBe(30);
  });

  it('keeps the width of the default arrows beside an updown narrower than them', () => {
    const narrow = node({}, { textureSlots: { updown: { x: 5, y: 8 } } });
    expect(spinBoxLayout(narrow, { x: 100, y: 30 }, 1).downRect.w).toBe(16);
  });

  it('widens the buttons to the default icon at the theme scale: 24 at 1.5', () => {
    expect(spinBoxLayout(LTR, { x: 100, y: 30 }, 1.5).upRect.w).toBe(24);
  });

  it('floors the field width at 0 when the rect is narrower than the buttons block (error path)', () => {
    expect(spinBoxLayout(LTR, { x: 10, y: 30 }, 1).fieldRect.w).toBe(0);
  });

  it('truncates a fractional rect size toward zero for the buttons, matching Size2i (edge case)', () => {
    const layout = spinBoxLayout(LTR, { x: 100.9, y: 29.9 }, 1);
    expect(layout.downRect.y + layout.downRect.h).toBe(29);
  });

  it('keeps the field at the fractional size, as its anchors and offsets place it (spin_box.cpp:394-395)', () => {
    const layout = spinBoxLayout(LTR, { x: 100.5, y: 29.5 }, 1);
    expect(layout.fieldRect).toEqual({ x: 0, y: 0, w: 82.5, h: 29.5 });
  });

  it('mirrors the fractional field under RTL', () => {
    expect(spinBoxLayout(RTL, { x: 100.5, y: 29.5 }, 1).fieldRect).toEqual({
      x: 18,
      y: 0,
      w: 82.5,
      h: 29.5,
    });
  });

  it('puts the buttons block on the LEFT under RTL layout (spin_box.cpp:403,409)', () => {
    // `buttons_left = is_layout_rtl() ? 0 : size.width - buttons_width` (:403) and
    // `field_and_buttons_separator_left = is_layout_rtl() ? buttons_width : size.width -
    // buttons_block_width` (:409). Same widths as the LTR case above, mirrored ends.
    const layout = spinBoxLayout(RTL, { x: 100, y: 30 }, 1);
    expect(layout.upRect).toEqual({ x: 0, y: 0, w: 16, h: 15 });
    expect(layout.downRect).toEqual({ x: 0, y: 15, w: 16, h: 15 });
    expect(layout.fieldAndButtonsSeparatorRect).toEqual({ x: 16, y: 0, w: 2, h: 30 });
  });

  it('mirrors the internal field rect under RTL layout (spin_box.cpp:394-395, control.cpp:1785-1787)', () => {
    // The field is the internal LineEdit's full-rect preset at offsets [0, -block]
    // (:394-395), so its own `_size_changed` mirror moves it to
    // `parent_width - x - w`, the far side of the buttons block.
    const layout = spinBoxLayout(RTL, { x: 100, y: 30 }, 1);
    expect(layout.fieldRect).toEqual({ x: 18, y: 0, w: 82, h: 30 });
  });

  it('leaves the field rect empty and pinned to the right edge when the rect is narrower than the buttons block under RTL (error path)', () => {
    expect(spinBoxLayout(RTL, { x: 10, y: 30 }, 1).fieldRect).toEqual({ x: 10, y: 0, w: 0, h: 30 });
  });
});

describe('spinBoxTextureSlots', () => {
  it('asks for the size of each icon the theme gives, those of a state no still frame shows included', () => {
    const themed = { ref: 'SubResource("a")', resources: solveNode().resources, isHeldLocally: true };
    const icons = { up_hover: themed, down_disabled: themed, updown: themed, not_an_icon: themed };
    const keys = spinBoxTextureSlots(node().node, icons).map(({ key }) => key);
    expect(new Set(keys)).toEqual(new Set(['up_hover', 'down_disabled', 'updown']));
  });
});

describe('builtSpinBoxIconRequests', () => {
  it('asks for each icon the theme gives a SpinBox that a Control builds', () => {
    const icon = { ref: 'SubResource("i")', resources: solveNode().resources, isHeldLocally: true };
    const spinBoxIcons: Record<string, ThemedIconRef> = { updown: icon, down_hover: icon };
    const builtIcons = (type: string) => (type === 'SpinBox' ? spinBoxIcons : {});
    expect(builtSpinBoxIconRequests(builtIcons).map((slot) => slot.key)).toEqual([
      'built:SpinBox:updown',
      'built:SpinBox:down_hover',
    ]);
  });

  it('asks for nothing without a theme', () => {
    expect(builtSpinBoxIconRequests()).toEqual([]);
  });
});

describe('spinBoxArrowIcon', () => {
  it.each([
    ['up', 'normal', 'up'],
    ['down', 'normal', 'down'],
    ['up', 'disabled', 'up_disabled'],
    ['down', 'disabled', 'down_disabled'],
  ] as const)('names the icon of a %s button that is %s', (direction, state, name) => {
    expect(spinBoxArrowIcon(direction, state)).toBe(name);
  });
});

describe('spinBoxArrowSize', () => {
  it('takes the size of the icon of the theme, whatever the theme scale', () => {
    expect(spinBoxArrowSize({ textureSlots: { up_disabled: { x: 9, y: 5 } } }, 'up_disabled', 2)).toEqual({
      x: 9,
      y: 5,
    });
  });

  it('takes the default arrow at the theme scale without one, and while it loads', () => {
    expect(spinBoxArrowSize({ textureSlots: { down: { x: 9, y: 5 } } }, 'up', 2)).toEqual({ x: 32, y: 16 });
    expect(spinBoxArrowSize({ textureSlots: { up: null } }, 'up', 1)).toEqual({ x: 16, y: 8 });
  });
});

describe('spinBoxIconRect (spin_box.cpp:475-478)', () => {
  const button = { x: 100, y: 20, w: 16, h: 15 };

  it('centres an icon in its button', () => {
    expect(spinBoxIconRect(button, { x: 10, y: 5 })).toEqual({ x: 103, y: 25, w: 10, h: 5 });
  });

  it('cuts an odd gap towards the button, outside it too', () => {
    expect(spinBoxIconRect(button, { x: 11, y: 8 })).toEqual({ x: 102, y: 23, w: 11, h: 8 });
    expect(spinBoxIconRect(button, { x: 21, y: 20 })).toEqual({ x: 98, y: 18, w: 21, h: 20 });
  });
});

describe('spinBoxUpdownSize', () => {
  const sized = (updown: SolveNode['textureSlots'][string]) =>
    spinBoxUpdownSize(node({}, { textureSlots: { updown } }));

  it('gives the size of an updown the theme sets', () => {
    expect(sized({ x: 22, y: 27 })).toEqual({ x: 22, y: 27 });
  });

  it('gives an updown with one side of 0, as only both sides at 0 leave it unassigned (spin_box.cpp:530)', () => {
    expect(sized({ x: 0, y: 27 })).toEqual({ x: 0, y: 27 });
  });

  it('gives null for no updown, one still loading and an empty one', () => {
    expect(spinBoxUpdownSize(node())).toBeNull();
    expect(sized(null)).toBeNull();
    expect(sized({ x: 0, y: 0 })).toBeNull();
  });
});

describe('spinBoxLayout reads the theme constants (spin_box.cpp:382-411)', () => {
  const SIZE = { x: 100, y: 30 };
  const buttonsWidth = (n: SolveNode) => spinBoxLayout(n, SIZE, 1).upRect.w;

  it('takes buttons_width above the icon width', () => {
    const layout = spinBoxLayout(withConstants({ buttons_width: 32 }), SIZE, 1);
    expect(layout.upRect).toEqual({ x: 68, y: 0, w: 32, h: 15 });
    expect(layout.fieldRect.w).toBe(100 - 32 - 2);
  });

  it('takes the icon width over a smaller buttons_width while set_min_buttons_width_from_icons is set', () => {
    expect(buttonsWidth(withConstants({ buttons_width: 8 }))).toBe(16);
  });

  it('takes a smaller buttons_width, 0 included, once set_min_buttons_width_from_icons is 0', () => {
    expect(buttonsWidth(withConstants({ buttons_width: 8, set_min_buttons_width_from_icons: 0 }))).toBe(8);
    expect(buttonsWidth(withConstants({ buttons_width: 0, set_min_buttons_width_from_icons: 0 }))).toBe(0);
  });

  it('takes the icon width for a negative buttons_width, whatever the flag says (spin_box.cpp:387)', () => {
    expect(buttonsWidth(withConstants({ buttons_width: -5, set_min_buttons_width_from_icons: 0 }))).toBe(16);
  });

  it('takes field_and_buttons_separation as the width of the gap', () => {
    const layout = spinBoxLayout(withConstants({ field_and_buttons_separation: 12 }), SIZE, 1);
    expect(layout.fieldRect.w).toBe(100 - 16 - 12);
    expect(layout.fieldAndButtonsSeparatorRect).toEqual({ x: 72, y: 0, w: 12, h: 30 });
  });

  it('puts buttons_vertical_separation between the buttons, the odd row below (spin_box.cpp:402-408)', () => {
    const layout = spinBoxLayout(withConstants({ buttons_vertical_separation: 7 }), SIZE, 1);
    expect(layout.upRect).toEqual({ x: 84, y: 0, w: 16, h: 11 });
    expect(layout.upAndDownButtonsSeparatorRect).toEqual({ x: 84, y: 11, w: 16, h: 7 });
    expect(layout.downRect).toEqual({ x: 84, y: 18, w: 16, h: 12 });
  });

  it.each([
    [100, 30],
    [-4, 0],
  ])('clamps a buttons_vertical_separation of %i to %i (spin_box.cpp:402)', (separation, clamped) => {
    const layout = spinBoxLayout(withConstants({ buttons_vertical_separation: separation }), SIZE, 1);
    expect(layout.upAndDownButtonsSeparatorRect.h).toBe(clamped);
  });
});

describe("the field's text", () => {
  it('wraps the formatted value in prefix/suffix, space-separated (happy path)', () => {
    expect(fieldText({ prefix: '$', suffix: 'kg', step: 0.25, value: 5.5 })).toBe('$ 5.5 kg');
  });

  it('omits an absent prefix/suffix entirely, not as an empty wrap (error path)', () => {
    expect(fieldText({ value: 5 })).toBe('5');
  });

  it('prints the digits the step needs (Math::range_step_decimals)', () => {
    expect(fieldText({ step: 0.01, value: 0.25 })).toBe('0.25');
  });

  it('prints nine decimals for a step of a billionth, the last threshold (math_funcs.cpp:73)', () => {
    expect(fieldText({ step: 0.000000001, value: 0.123456789 })).toBe('0.123456789');
  });

  it('prints every digit for a zero step, under the 1e-13 floor', () => {
    expect(fieldText({ step: 0, value: 0.123 })).toBe('0.123');
  });

  it('falls back to step=1 (Range default) when unset (edge case)', () => {
    expect(fieldText({ value: 5.5 })).toBe('6'); // step_decimals(1) = 0, so String::num rounds with %.0lf
  });
});

describe('spinBoxUpButtonState / spinBoxDownButtonState', () => {
  it('disables both buttons together when not editable (happy path)', () => {
    const props: SpinBoxProperties = controlProps({ name: 'S', editable: false, minValue: 0, maxValue: 10 });
    expect(spinBoxUpButtonState(props, 5)).toBe('disabled');
    expect(spinBoxDownButtonState(props, 5)).toBe('disabled');
  });

  it('disables only the button whose bound the value has reached (error path)', () => {
    const props: SpinBoxProperties = controlProps({ name: 'S', minValue: 0, maxValue: 10 });
    expect(spinBoxUpButtonState(props, 10)).toBe('disabled');
    expect(spinBoxDownButtonState(props, 10)).toBe('normal');
    expect(spinBoxUpButtonState(props, 0)).toBe('normal');
    expect(spinBoxDownButtonState(props, 0)).toBe('disabled');
  });

  it('stays enabled at the bound when allow_greater/allow_lesser lifts it (edge case)', () => {
    const props: SpinBoxProperties = controlProps({
      name: 'S',
      minValue: 0,
      maxValue: 10,
      allowGreater: true,
      allowLesser: true,
    });
    expect(spinBoxUpButtonState(props, 10)).toBe('normal');
    expect(spinBoxDownButtonState(props, 0)).toBe('normal');
  });
});

describe('spinBoxIconColor', () => {
  const defaultColors = withThemeItems(node()).colors;

  it('reads control_font_color and control_font_disabled_color from the default theme', () => {
    expect(spinBoxIconColor(defaultColors, 'up', 'normal')).toEqual({ r: 0.875, g: 0.875, b: 0.875, a: 1 });
    expect(spinBoxIconColor(defaultColors, 'down', 'disabled')).toEqual({
      r: 0.875,
      g: 0.875,
      b: 0.875,
      a: 0.5,
    });
  });

  it('reads a theme_override_colors entry folded into n.colors for its own direction only', () => {
    const colors = { ...defaultColors, up_icon_modulate: { r: 1, g: 0, b: 0, a: 1 } };
    expect(spinBoxIconColor(colors, 'up', 'normal')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(spinBoxIconColor(colors, 'down', 'normal')).toEqual({ r: 0.875, g: 0.875, b: 0.875, a: 1 });
  });

  it('throws on a colour record without the item', () => {
    expect(() => spinBoxIconColor({}, 'up', 'normal')).toThrow(/up_icon_modulate/);
  });
});

describe('spinBoxMinimumSize at a theme scale (spin_box.cpp:382-397)', () => {
  it('widens the buttons block to the scaled arrow: the same minimum as themed 24x12 arrows', () => {
    const at15 = createSolveContext(nativeTheme(1.5), measureText);
    const themed = node({}, { textureSlots: { up: { x: 24, y: 12 }, down: { x: 24, y: 12 } } });

    expect(spinBoxMinimumSize(node(), at15)).toEqual(spinBoxMinimumSize(themed, at15));
    expect(spinBoxMinimumSize(node(), at15).x).toBeGreaterThan(spinBoxMinimumSize(node(), ctx()).x);
  });
});

describe('spinBoxMinimumSize', () => {
  it("floors LineEdit's own minimum size plus the buttons block width (happy path)", () => {
    const result = spinBoxMinimumSize(node(), ctx());
    expect(result.x).toBeCloseTo(8 + 4 * W_ADVANCE + 18, 5);
    expect(result.y).toBe(8 + FONT_HEIGHT);
  });

  it('contributes zero em-width when no measurer is wired (error path)', () => {
    const result = spinBoxMinimumSize(node(), ctx(false));
    expect(result.x).toBe(8 + 18);
  });

  it('widens the buttons block on a themed "down" icon wider than the vendored 16 (spin_box.cpp:82-86,382-397)', () => {
    const n = node({}, { textureSlots: { down: { x: 40, y: 8 } } });
    const result = spinBoxMinimumSize(n, ctx(false));
    // blockWidth = max(18, 40+2) = 42, against the untethered 18.
    expect(result.x).toBe(8 + 42);
  });

  it('adds the buttons block of the theme constants', () => {
    const n = withConstants({ buttons_width: 32, field_and_buttons_separation: 9 });
    expect(spinBoxMinimumSize(n, ctx(false)).x).toBe(8 + 32 + 9);
  });
});

describe("the field's text in a locale (spin_box.cpp:91-93)", () => {
  it('writes the value in the digits of the locale, and keeps the prefix and suffix as they are', () => {
    expect(fieldText({ prefix: '$', suffix: 'kg', step: 0.25, value: 5.5 }, 'ar')).toBe('$ ٥٫٥ kg');
  });

  it('writes ASCII digits while localize_numeral_system is off', () => {
    expect(fieldText({ localizeNumeralSystem: false, value: 5.5 }, 'ar')).toBe('6');
  });
});

describe('the inner LineEdit reads its items through the ancestor Theme chain', () => {
  const box: TscnInternalResource = {
    id: 'box',
    type: 'StyleBoxFlat',
    data: {
      content_margin_left: '10.0',
      content_margin_top: '9.0',
      content_margin_right: '10.0',
      content_margin_bottom: '9.0',
    },
  };

  function under(overrides: Partial<ThemeResource>): SolveNode {
    const themeResource: ThemeResource = {
      defaultFont: null,
      defaultFontSize: undefined,
      fonts: {},
      fontSizes: {},
      typeVariations: {},
      properties: {},
      resources: { externalResources: [], internalResources: [box] },
      ...overrides,
    };
    return node({}, { themeChain: [themeResource] });
  }

  it('sizes the field from the LineEdit normal stylebox of the Theme', () => {
    const themed = under({ styles: { LineEdit: { normal: 'SubResource("box")' } } });
    const result = spinBoxMinimumSize(themed, ctx(false));
    expect(result.x).toBe(20 + 18);
    expect(result.y).toBe(18 + FONT_HEIGHT);
  });
});
