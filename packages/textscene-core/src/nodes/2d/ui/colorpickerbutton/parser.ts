/**
 * ColorPickerButton parser: the Button parse plus the `color` swatch.
 * `edit_alpha` and `edit_intensity` stay unread: they change only the popup
 * ColorPicker (`color_picker.cpp:2519-2520`, `color_picker.cpp:2505-2524`), a `Window` that never draws here.
 */

import type { ParsedHeading } from '../../../../parser/utils';
import { parseButton } from '../button/parser';
import type { ColorPickerButtonProperties } from './types';
import { COLOR_PICKER_BUTTON_DEFAULT_COLOR } from '../../../../godot/scene/colorPicker';

export function parseColorPickerButton(
  heading: ParsedHeading,
  properties: Record<string, string>
): ColorPickerButtonProperties {
  const result: ColorPickerButtonProperties = { ...parseButton(heading, properties) };
  result.color = properties.color || COLOR_PICKER_BUTTON_DEFAULT_COLOR;
  return result;
}
