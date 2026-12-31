import type { ParsedHeading } from '../../../parser/utils';
import { parseColorOrUndefined } from '../../../utils/colorParser';
import { parseNode3D } from '../../base/node3d/parser';
import type { Path3DProperties } from './types';

export function parsePath3D(heading: ParsedHeading, properties: Record<string, string>): Path3DProperties {
  const base = parseNode3D(heading, properties);
  const result: Path3DProperties = { ...base };
  if (properties.curve) result.curve = properties.curve;
  const customColor = parseColorOrUndefined(properties.debug_custom_color);
  if (customColor) result.debug_custom_color = customColor;
  return result;
}
