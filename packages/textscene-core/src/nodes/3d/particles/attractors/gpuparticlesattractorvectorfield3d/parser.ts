import type { ParsedHeading } from '../../../../../parser/utils';
import { parseAttractorForce } from '../../volume/attractorForce';
import { parseBoxVolume } from '../../volume/parseBoxVolume';
import { parseFieldTexture } from '../../volume/fieldTexture';
import type { VectorFieldAttractorProperties } from '../../volume/types';

export const parseVectorFieldAttractor = (
  heading: ParsedHeading,
  properties: Record<string, string>
): VectorFieldAttractorProperties => ({
  ...parseBoxVolume(heading, properties),
  ...parseAttractorForce(properties, heading.type),
  ...parseFieldTexture(properties),
});
