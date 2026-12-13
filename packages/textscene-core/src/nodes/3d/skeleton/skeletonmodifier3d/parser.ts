/** SkeletonModifier3D parser: the Node3D base parse plus `active` and `influence`. */

import type { ParsedHeading } from '../../../../parser/utils';
import { boolArgument, floatArgument } from '../shared/modifierSettings';
import { parseNode3D } from '../../../base/node3d/parser';
import type { SkeletonModifier3DProperties } from './types';

export function parseSkeletonModifier3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): SkeletonModifier3DProperties {
  return {
    ...parseNode3D(heading, properties),
    active: boolArgument(properties.active, true),
    influence: floatArgument(properties.influence, 1, 'SkeletonModifier3D influence'),
  };
}
