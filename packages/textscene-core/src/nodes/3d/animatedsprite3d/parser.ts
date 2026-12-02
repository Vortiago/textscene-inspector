import type { ParsedHeading } from '../../../parser/utils';
import { parseGeometryInstance3D } from '../geometryinstance3d/parser';
import { parseSpriteBase3D } from '../sprites/shared/baseParser';
import type { AnimatedSprite3DProperties } from './types';

export function parseAnimatedSprite3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): AnimatedSprite3DProperties {
  return {
    ...parseGeometryInstance3D(heading, properties),
    ...parseSpriteBase3D(properties, 'AnimatedSprite3D'),
  };
}
