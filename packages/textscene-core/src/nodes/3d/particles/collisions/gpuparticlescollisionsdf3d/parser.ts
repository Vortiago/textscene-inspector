import type { ParsedHeading } from '../../../../../parser/utils';
import { parseCollisionCull } from '../../volume/collisionCull';
import { parseFieldTexture } from '../../volume/fieldTexture';
import { parseSdfVolume } from '../../volume/parseSdfVolume';
import type { SdfCollisionProperties } from '../../volume/types';

export const parseSdfCollision = (
  heading: ParsedHeading,
  properties: Record<string, string>
): SdfCollisionProperties => ({
  ...parseSdfVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
  ...parseFieldTexture(properties),
});
