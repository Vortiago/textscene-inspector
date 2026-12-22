import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_EXPAND_FILL } from '../../../../godot/scene/control';
import { parseHBoxContainer } from '../hboxcontainer/parser';
import type { HBoxContainerProperties } from '../hboxcontainer/types';

export function parseOpenXRInteractionProfileEditor(
  heading: ParsedHeading,
  properties: Record<string, string>
): HBoxContainerProperties {
  const result = parseHBoxContainer(heading, properties);
  // Godot leaves a class default out of the file: openxr_interaction_profile_editor.cpp:166-167.
  result.sizeFlagsHorizontal ??= SIZE_EXPAND_FILL;
  result.sizeFlagsVertical ??= SIZE_EXPAND_FILL;
  return result;
}
