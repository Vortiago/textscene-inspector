import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_SHRINK_BEGIN } from '../../../../godot/scene/control';
import { parseSlider } from '../shared/slider';
import type { VSliderProperties } from './types';

export function parseVSlider(heading: ParsedHeading, properties: Record<string, string>): VSliderProperties {
  const result = parseSlider(heading, properties);
  // Godot leaves a class default out of the file: slider.h:129.
  result.sizeFlagsHorizontal ??= SIZE_SHRINK_BEGIN;
  return result;
}
