import type { ParsedHeading } from '../../../../../parser/utils';
import { parseAttractorForce } from '../../volume/attractorForce';
import { parseSphereVolume } from '../../volume/parseSphereVolume';
import type { SphereAttractorProperties } from '../../volume/types';

export const parseSphereAttractor = (
  heading: ParsedHeading,
  properties: Record<string, string>
): SphereAttractorProperties => ({
  ...parseSphereVolume(heading, properties),
  ...parseAttractorForce(properties, heading.type),
});
