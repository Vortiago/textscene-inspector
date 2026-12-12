import type { ParsedHeading } from '../../../../../parser/utils';
import { parseCollisionCull } from '../../volume/collisionCull';
import { parseSphereVolume } from '../../volume/parseSphereVolume';
import type { SphereCollisionProperties } from '../../volume/types';

export const parseSphereCollision = (
  heading: ParsedHeading,
  properties: Record<string, string>
): SphereCollisionProperties => ({
  ...parseSphereVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
});
