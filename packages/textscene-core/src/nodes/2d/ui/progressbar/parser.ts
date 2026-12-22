import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_SHRINK_BEGIN } from '../../../../godot/scene/control';
import { parseOptionalBool, parseOptionalInt } from '../../../../parser/valueParsers';
import { parseControl } from '../control/parser';
import { parseRange } from '../shared/range';
import type { ProgressBarProperties } from './types';

export function parseProgressBar(
  heading: ParsedHeading,
  properties: Record<string, string>
): ProgressBarProperties {
  const control = parseControl(heading, properties);
  return {
    ...control,
    // Godot leaves a class default out of the file: progress_bar.cpp:291.
    sizeFlagsVertical: control.sizeFlagsVertical ?? SIZE_SHRINK_BEGIN,
    // ProgressBar's default `step` is 0.01, measured with
    // `ClassDB.class_get_property_default_value` (4.6.3). `_calc_value` snaps
    // `value` to it, so an omitted key is not "no snap".
    ...parseRange(properties, { step: 0.01 }),
    fillMode: parseOptionalInt(properties.fill_mode),
    showPercentage: parseOptionalBool(properties.show_percentage),
    indeterminate: parseOptionalBool(properties.indeterminate),
    editorPreviewIndeterminate: parseOptionalBool(properties.editor_preview_indeterminate),
  };
}
