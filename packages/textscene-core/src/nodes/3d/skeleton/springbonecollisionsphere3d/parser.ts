import type { ParsedHeading } from '../../../../parser/utils';
import { boolArgument, floatArgument } from '../shared/modifierSettings';
import { parseSpringBoneCollision3D } from '../springbonecollision3d/parser';
import type { SpringBoneCollisionSphere3DProperties } from './types';

export function parseSpringBoneCollisionSphere3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): SpringBoneCollisionSphere3DProperties {
  return {
    ...parseSpringBoneCollision3D(heading, properties),
    radius: floatArgument(properties.radius, 0.1, 'SpringBoneCollisionSphere3D radius'),
    inside: boolArgument(properties.inside, false),
  };
}
