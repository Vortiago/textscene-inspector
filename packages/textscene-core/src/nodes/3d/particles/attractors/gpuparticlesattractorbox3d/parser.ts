import type { ParsedHeading } from '../../../../../parser/utils';
import { parseAttractorForce } from '../../volume/attractorForce';
import { parseBoxVolume } from '../../volume/parseBoxVolume';
import type { BoxAttractorProperties } from '../../volume/types';

export const parseBoxAttractor = (
  heading: ParsedHeading,
  properties: Record<string, string>
): BoxAttractorProperties => ({
  ...parseBoxVolume(heading, properties),
  ...parseAttractorForce(properties, heading.type),
});
