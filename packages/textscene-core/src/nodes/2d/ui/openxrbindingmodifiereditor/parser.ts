import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_EXPAND_FILL } from '../../../../godot/scene/control';
import type { ControlProperties } from '../control/types';
import { parsePanelContainer } from '../panelcontainer/parser';

export function parseOpenXRBindingModifierEditor(
  heading: ParsedHeading,
  properties: Record<string, string>
): ControlProperties {
  const result = parsePanelContainer(heading, properties);
  // Godot leaves a class default out of the file: openxr_binding_modifier_editor.cpp:249.
  result.sizeFlagsHorizontal ??= SIZE_EXPAND_FILL;
  return result;
}
