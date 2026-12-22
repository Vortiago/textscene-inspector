import type { ParsedHeading } from '../../../../parser/utils';
import { SIZE_SHRINK_BEGIN } from '../../../../godot/scene/control';
import { parseSlider } from '../shared/slider';
import type { HSliderProperties } from './types';

export function parseHSlider(heading: ParsedHeading, properties: Record<string, string>): HSliderProperties {
  const result = parseSlider(heading, properties);
  // slider.h:121
  result.sizeFlagsVertical ??= SIZE_SHRINK_BEGIN;
  return result;
}
