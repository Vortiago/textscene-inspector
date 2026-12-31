import type { ParsedHeading } from '../../../../parser/utils';
import { parseCast2D } from '../shared/parseCast2D';
import type { ShapeCast2DProperties } from './types';

export function parseShapeCast2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): ShapeCast2DProperties {
  return { ...parseCast2D(heading, properties), shape: properties.shape };
}
