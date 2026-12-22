/**
 * SpinBox's native rect solver: `SpinBox::get_minimum_size` (`scene/gui/spin_box.cpp:82-86`),
 * `_compute_sizes`/`_get_widest_button_icon_width` (`:382-427`), `_update_text` (`:88-114`) and
 * `_update_buttons_state_for_current_value` (`:635-645`), with its internal LineEdit. `Component.tsx`
 * paints the buttons, and the LineEdit's own painter draws the field.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { stringNum } from '../../../../godot/string/stringNumber';
import { formatControlNumber } from '../../../../godot/text/numberFormat';
import type {
  BuiltIconsFn,
  MinimumSizeFn,
  TextureSlotRequest,
  TextureSlotsFn,
} from '../../../../r3f/controls/native/solverRegistry';
import { themedSlotRequests } from '../../../../r3f/controls/native/solverRegistry';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { controlLayoutOrder, type SolveNode } from '../../../../r3f/controls/native/solveTree';
import {
  builtIconRequests,
  internalControlsOf,
  registerInternalControls,
  type InternalControlsFn,
  type InternalLayoutFn,
} from '../../../../r3f/controls/native/internalControls';
import { parseTextDirectionProperties } from '../../../../parser/textDirectionParser';
import { parseStructuredTextOverride } from '../../../../parser/structuredTextOverrideParser';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import type { LineEditProperties } from '../lineedit/types';
import { resolveRangeValue } from '../shared/range';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SpinBoxProperties } from './types';
import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';
import { themedIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import type { Rgba } from '../../../../godot/math/math';
import { RANGE_DEFAULT_STEP } from '../../../../godot/scene/range';
import { SPIN_BOX_FIELD_VARIATION } from '../../../../godot/scene/spinBox';
import { stepDecimals } from '../../../../godot/math/doubleMath';
import { maxOf } from '../../../../godot/math/extremes';

/** `value_up.svg`/`value_down.svg` (`scene/theme/icons/`) declare `width="16" height="8"`. */
const SPIN_BOX_ARROW_ICON_SIZE: Vector2 = { x: 16, y: 8 };

/** An icon in the middle of `box`, centred in integers (spin_box.cpp:475-478,490-491). */
export function spinBoxIconRect(box: Rect2, { x: w, y: h }: Vector2): Rect2 {
  return { x: box.x + Math.trunc((box.w - w) / 2), y: box.y + Math.trunc((box.h - h) / 2), w, h };
}

export type SpinBoxDirection = 'up' | 'down';
export type SpinBoxButtonState = 'normal' | 'disabled';

/** The hover and pressed icons count for the width of the buttons, and no still frame draws them. */
const ARROW_ICON_NAMES = [
  'up',
  'up_hover',
  'up_pressed',
  'up_disabled',
  'down',
  'down_hover',
  'down_pressed',
  'down_disabled',
] as const;

type SpinBoxArrowIcon = (typeof ARROW_ICON_NAMES)[number];

const SPIN_BOX_ICON_NAMES = ['updown', ...ARROW_ICON_NAMES] as const;

export const spinBoxTextureSlots: TextureSlotsFn = (_node, themedIcons = {}) =>
  themedSlotRequests(SPIN_BOX_ICON_NAMES, themedIcons);

/** @canonical The icon slots of each SpinBox that a Control builds, for the `TextureSlotsFn` of that Control */
export const builtSpinBoxIconRequests = (builtIcons?: BuiltIconsFn): TextureSlotRequest[] =>
  builtIconRequests('SpinBox', SPIN_BOX_ICON_NAMES, builtIcons);

/** The theme item of the arrow a button draws (spin_box.cpp:446-449,460-463). */
export function spinBoxArrowIcon(direction: SpinBoxDirection, state: SpinBoxButtonState): SpinBoxArrowIcon {
  return state === 'disabled' ? `${direction}_disabled` : direction;
}

export function spinBoxArrowSize(
  n: Pick<SolveNode, 'textureSlots'>,
  name: SpinBoxArrowIcon,
  scale: number
): Vector2 {
  return themedIconSize(n.textureSlots, name, SPIN_BOX_ARROW_ICON_SIZE, scale);
}

/** Null while the deprecated `updown` is unassigned: its default is empty (spin_box.cpp:530). */
export function spinBoxUpdownSize({ textureSlots }: Pick<SolveNode, 'textureSlots'>): Vector2 | null {
  const size = textureSlots.updown;
  return size && (size.x !== 0 || size.y !== 0) ? size : null;
}

/** `_get_widest_button_icon_width` (`spin_box.cpp:413-427`). */
function spinBoxWidestButtonIconWidth(n: Pick<SolveNode, 'textureSlots'>, scale: number): number {
  const arrowWidths = ARROW_ICON_NAMES.map((name) => spinBoxArrowSize(n, name, scale).x);
  return Math.max(spinBoxUpdownSize(n)?.x ?? 0, maxOf(arrowWidths));
}

type SpinBoxThemed = Pick<SolveNode, 'constants' | 'textureSlots'>;

/** The width at the end of the SpinBox that the field leaves free. */
interface SpinBoxButtonsBlock {
  buttonsWidth: number;
  /** `field_and_buttons_separation`, the gap between the field and the buttons. */
  gapWidth: number;
}

/** A negative `buttons_width` takes the icon width, whatever the flag says (`spin_box.cpp:382-391,401`). */
function spinBoxButtonsBlock(n: SpinBoxThemed, scale: number): SpinBoxButtonsBlock {
  const wantedWidth = requiredThemeItem(n.constants, 'buttons_width');
  const fitsIcons =
    requiredThemeItem(n.constants, 'set_min_buttons_width_from_icons') !== 0 || wantedWidth < 0;
  return {
    buttonsWidth: fitsIcons ? Math.max(wantedWidth, spinBoxWidestButtonIconWidth(n, scale)) : wantedWidth,
    gapWidth: requiredThemeItem(n.constants, 'field_and_buttons_separation'),
  };
}

interface SpinBoxLayout {
  /** The internal field's rect: `line_edit`'s full-rect preset with a right offset of `-buttons_block_width` (`spin_box.cpp:394-395`). */
  fieldRect: Rect2;
  /** The up (increment) button's own rect. */
  upRect: Rect2;
  /** The down (decrement) button's own rect. */
  downRect: Rect2;
  /** Both buttons and the gap between them. */
  buttonsRect: Rect2;
  /** The gap between the two buttons (`spin_box.cpp:408,481`), of no height by default. */
  upAndDownButtonsSeparatorRect: Rect2;
  /** The full-height gap between the field and the buttons (`spin_box.cpp:409-410,482`). */
  fieldAndButtonsSeparatorRect: Rect2;
}

/** The buttons read a truncated `Size2i`, and the field keeps its fraction (`spin_box.cpp:394-411`). */
export function spinBoxLayout(
  n: SpinBoxThemed & Pick<SolveNode, 'rtl'>,
  rectSize: Vector2,
  scale: number
): SpinBoxLayout {
  const w = Math.trunc(rectSize.x);
  const h = Math.trunc(rectSize.y);
  const { buttonsWidth, gapWidth } = spinBoxButtonsBlock(n, scale);
  const blockWidth = buttonsWidth + gapWidth;
  const buttonsLeft = n.rtl ? 0 : w - buttonsWidth;
  const gapLeft = n.rtl ? buttonsWidth : w - blockWidth;
  const gapHeight = Math.min(Math.max(requiredThemeItem(n.constants, 'buttons_vertical_separation'), 0), h);
  const upHeight = Math.trunc((h - gapHeight) / 2);
  const downTop = upHeight + gapHeight;

  return {
    fieldRect: spinBoxFieldRect(rectSize, blockWidth, n.rtl),
    upRect: { x: buttonsLeft, y: 0, w: buttonsWidth, h: upHeight },
    downRect: { x: buttonsLeft, y: downTop, w: buttonsWidth, h: h - downTop },
    buttonsRect: { x: buttonsLeft, y: 0, w: buttonsWidth, h },
    upAndDownButtonsSeparatorRect: { x: buttonsLeft, y: upHeight, w: buttonsWidth, h: gapHeight },
    fieldAndButtonsSeparatorRect: { x: gapLeft, y: 0, w: gapWidth, h },
  };
}

/**
 * The LineEdit's rect: no RTL branch of its own, since `Control::_size_changed` mirrors it
 * (`control.cpp:1785-1787`) to `parent_width - x - w`.
 */
function spinBoxFieldRect(rectSize: Vector2, blockWidth: number, rtl: boolean): Rect2 {
  const w = Math.max(0, rectSize.x - blockWidth);
  return { x: rtl ? rectSize.x - w : 0, y: 0, w, h: rectSize.y };
}

/** `Math::range_step_decimals` (`core/math/math_funcs.cpp:89-94`): `step < 1e-13` (an unset or zero step) leaves `String::num`'s digits unlimited. */
function rangeStepDecimals(step: number): number {
  if (step < 0.0000000000001) return 16;
  return stepDecimals(step);
}

/**
 * `SpinBox::_update_text` (`spin_box.cpp:88-114`) for a still frame. The value takes the digits of
 * `locale` (`:91-93`). `line_edit->is_editing()` is always false, so the prefix and suffix always apply.
 * `accepted` stays `true` without a live edit, so the `update_on_text_changed` re-format never runs.
 */
function spinBoxDisplayText(props: SpinBoxProperties, resolvedValue: number, locale: string): string {
  const step = props.step ?? RANGE_DEFAULT_STEP;
  let text = formatControlNumber(stringNum(resolvedValue, rangeStepDecimals(step)), {
    locale,
    localizeNumeralSystem: props.localizeNumeralSystem,
  });
  const prefix = props.prefix ?? '';
  const suffix = props.suffix ?? '';
  if (prefix !== '') text = `${prefix} ${text}`;
  if (suffix !== '') text = `${text} ${suffix}`;
  return text;
}

/** `is_fully_disabled = !is_editable()` (`spin_box.cpp:444`): gates both buttons whatever their own state. */
function spinBoxFullyDisabled(props: SpinBoxProperties): boolean {
  return props.editable === false;
}

/** `_update_buttons_state_for_current_value` (`spin_box.cpp:635-646`): a button disables at its bound unless the range lets the value go past it. */
function spinBoxRangeButtonState(value: number, bound: number, allowsBeyond: boolean): SpinBoxButtonState {
  return value === bound && !allowsBeyond ? 'disabled' : 'normal';
}

export function spinBoxUpButtonState(props: SpinBoxProperties, resolvedValue: number): SpinBoxButtonState {
  if (spinBoxFullyDisabled(props)) return 'disabled';
  return spinBoxRangeButtonState(resolvedValue, props.maxValue ?? 100, props.allowGreater === true);
}

export function spinBoxDownButtonState(props: SpinBoxProperties, resolvedValue: number): SpinBoxButtonState {
  if (spinBoxFullyDisabled(props)) return 'disabled';
  return spinBoxRangeButtonState(resolvedValue, props.minValue ?? 0, props.allowLesser === true);
}

const SPIN_BOX_ICON_COLOR_KEYS: Record<SpinBoxDirection, Record<SpinBoxButtonState, string>> = {
  up: { normal: 'up_icon_modulate', disabled: 'up_disabled_icon_modulate' },
  down: { normal: 'down_icon_modulate', disabled: 'down_disabled_icon_modulate' },
};

export function spinBoxIconColor(
  colors: SolveNode['colors'],
  direction: SpinBoxDirection,
  state: SpinBoxButtonState
): Rgba {
  return requiredThemeItem(colors, SPIN_BOX_ICON_COLOR_KEYS[direction][state]);
}

/** The field's name, so its path is `<spin box>/@LineEdit`. */
const SPIN_BOX_FIELD_NAME = 'LineEdit';

/**
 * The internal LineEdit (`spin_box.cpp:724-731`): left-aligned and editable by default, then given
 * the SpinBox's `alignment` (`:543`), `editable` (`:603`) and the text `_update_text` writes (`:88-114`).
 */
const spinBoxInternalControls: InternalControlsFn = (spinBox) => {
  const props = spinBox.node.properties as SpinBoxProperties;
  const value = resolveRangeValue(props, controlLayoutOrder(spinBox));
  const properties: Partial<LineEditProperties> = {
    ...parseTextDirectionProperties({}, 'LineEdit'),
    ...parseStructuredTextOverride({}),
    text: spinBoxDisplayText(props, value, spinBox.locale),
    editable: props.editable !== false,
    alignment: props.alignment ?? HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT,
  };
  const field = {
    type: 'LineEdit',
    name: SPIN_BOX_FIELD_NAME,
    properties,
    variation: SPIN_BOX_FIELD_VARIATION,
  };
  return [{ mode: 'front', spec: field }];
};

/** `_compute_sizes` (`:382-397`): the field fills the SpinBox less the buttons block. */
const spinBoxInternalLayout: InternalLayoutFn = (spinBox, internals, rect, ctx) => {
  const { fieldRect } = spinBoxLayout(spinBox, { x: rect.w, y: rect.h }, ctx.theme.scale);
  return new Map(internals.map(({ node }) => [node.path, fieldRect]));
};

/** `SpinBox::get_minimum_size` (`spin_box.cpp:82-86`): the field's combined minimum plus the buttons block. */
export const spinBoxMinimumSize: MinimumSizeFn = (n, ctx) => {
  const [field] = internalControlsOf(n, ctx.theme);
  const fieldMin = field ? ctx.combinedMinimumSize(field.node) : VECTOR2_ZERO;
  const { buttonsWidth, gapWidth } = spinBoxButtonsBlock(n, ctx.theme.scale);
  return { x: fieldMin.x + buttonsWidth + gapWidth, y: fieldMin.y };
};

registerInternalControls('SpinBox', spinBoxInternalControls, spinBoxInternalLayout);
