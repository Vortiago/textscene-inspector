import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_SHRINK_BEGIN } from '../../../../godot/scene/control';
import { parseScrollBar } from '../shared/scrollBar';
import type { HScrollBarProperties } from './types';

export function parseHScrollBar(
  heading: ParsedHeading,
  properties: Record<string, string>
): HScrollBarProperties {
  const result = parseScrollBar(heading, properties);
  // Godot leaves a class default out of the file: scroll_bar.h:144.
  result.sizeFlagsVertical ??= SIZE_SHRINK_BEGIN;
  return result;
}
