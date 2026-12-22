import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_SHRINK_BEGIN } from '../../../../godot/scene/control';
import { parseScrollBar } from '../shared/scrollBar';
import type { VScrollBarProperties } from './types';

export function parseVScrollBar(
  heading: ParsedHeading,
  properties: Record<string, string>
): VScrollBarProperties {
  const result = parseScrollBar(heading, properties);
  // Godot leaves a class default out of the file: scroll_bar.h:155.
  result.sizeFlagsHorizontal ??= SIZE_SHRINK_BEGIN;
  return result;
}
