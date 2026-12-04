import type { ParsedHeading } from '../../../../../parser/utils';
import { parseBoxVolume } from '../../volume/parseBoxVolume';
import { parseCollisionCull } from '../../volume/collisionCull';
import type { BoxCollisionProperties } from '../../volume/types';

export const parseBoxCollision = (
  heading: ParsedHeading,
  properties: Record<string, string>
): BoxCollisionProperties => ({
  ...parseBoxVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
});
