/**
 * `is_color_overbright` (`scene/gui/color_picker.cpp:56-58`): any channel past 1, an HDR colour one
 * sRGB-to-linear conversion cannot preview, so ColorPicker and ColorPickerButton draw a warning
 * glyph over it (`themeIcons.ts`'s `COLOR_PICKER_OVERBRIGHT_ICON`).
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import type { Vector2 } from '../../../../godot/math/vector';
import { themedIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { COLOR_PICKER_OVERBRIGHT_ICON_SIZE } from '../../../../r3f/controls/native/themeIcons';

export function isColorOverbright(color: { r: number; g: number; b: number }): boolean {
  return color.r > 1 || color.g > 1 || color.b > 1;
}

const OVERBRIGHT_ICON_SIZE = { x: COLOR_PICKER_OVERBRIGHT_ICON_SIZE, y: COLOR_PICKER_OVERBRIGHT_ICON_SIZE };

/** @canonical The size a Control draws `overbright_indicator` at, from its texture slots and the theme scale */
export function overbrightIndicatorSize(slots: SolveNode['textureSlots'], scale: number): Vector2 {
  return themedIconSize(slots, 'overbright_indicator', OVERBRIGHT_ICON_SIZE, scale);
}
