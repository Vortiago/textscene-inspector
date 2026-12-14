/** DirectionalLight3D parser: the Light3D surface, the directional shadow and the sky mode. */

import type { ParsedHeading } from '../../../../parser/utils';
import type { DirectionalLight3DProperties } from './types';
import { parseNode3D } from '../../../base/node3d/parser';
import { parseBaseLightWithNormalBias } from '../shared/parser';
import { parseOptionalBool, parseOptionalFloat, parseOptionalInt } from '../../../../parser/valueParsers';

export function parseDirectionalLight3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): DirectionalLight3DProperties {
  const node3dProps = parseNode3D(heading, properties);
  const baseLightProps = parseBaseLightWithNormalBias(properties);

  return {
    ...node3dProps,
    ...baseLightProps,
    ...parseDirectionalSky(properties),
    shadow_transmittance_bias: parseOptionalFloat(properties.shadow_transmittance_bias),
    directional_shadow_mode: parseOptionalInt(properties.directional_shadow_mode),
    directional_shadow_split_1: parseOptionalFloat(properties.directional_shadow_split_1),
    directional_shadow_split_2: parseOptionalFloat(properties.directional_shadow_split_2),
    directional_shadow_split_3: parseOptionalFloat(properties.directional_shadow_split_3),
    directional_shadow_blend_splits: parseOptionalBool(properties.directional_shadow_blend_splits),
    directional_shadow_max_distance: parseOptionalFloat(properties.directional_shadow_max_distance),
    directional_shadow_pancake_size: parseOptionalFloat(properties.directional_shadow_pancake_size),
    directional_shadow_fade_start: parseOptionalFloat(properties.directional_shadow_fade_start),
  };
}

export function parseDirectionalSky(properties: Readonly<Record<string, string>>) {
  return {
    sky_mode: parseOptionalInt(properties.sky_mode),
    light_angular_distance: parseOptionalFloat(properties.light_angular_distance),
  };
}
