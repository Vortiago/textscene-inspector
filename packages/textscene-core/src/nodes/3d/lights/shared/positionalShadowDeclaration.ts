/**
 * The shadow an OmniLight3D or SpotLight3D declares to the scene's positional shadow fitter, with
 * Godot's class default for each property it leaves out.
 */

import { useMemo } from 'react';
import { LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';
import { positionalSoftShadow } from '../../../../godot/rendering/lights/positionalShadow';
import {
  positionalShadowUserData,
  type PositionalShadowDeclaration,
} from '../../../../r3f/positionalShadow/declaration';
import { softShadowRadius } from '../../../../r3f/positionalShadow/softShadowRadius';
import type { PositionalLightProperties } from './types';

/** The properties an omni or spot light's shadow declaration reads. */
type PositionalShadowProperties = Pick<
  PositionalLightProperties,
  'shadow_normal_bias' | 'shadow_blur' | 'light_size' | 'shadow_bias' | 'shadow_transmittance_bias'
>;

export function positionalShadowDeclaration(
  properties: PositionalShadowProperties
): PositionalShadowDeclaration {
  const blur = properties.shadow_blur ?? LIGHT_3D_DEFAULTS.shadowBlur;
  const softShadow = positionalSoftShadow(properties.light_size ?? LIGHT_3D_DEFAULTS.size, blur);
  return {
    normalBias: properties.shadow_normal_bias ?? LIGHT_3D_DEFAULTS.shadowNormalBias,
    softShadowRadius: softShadowRadius(softShadow),
    ...(properties.shadow_bias !== undefined && { bias: properties.shadow_bias }),
    blur,
    transmittanceBias: properties.shadow_transmittance_bias ?? LIGHT_3D_DEFAULTS.shadowTransmittanceBias,
  };
}

/** The light's `userData`, rebuilt only when a property the declaration reads changes. */
export function usePositionalShadowUserData({
  shadow_normal_bias,
  shadow_blur,
  light_size,
  shadow_bias,
  shadow_transmittance_bias,
}: PositionalShadowProperties): Record<string, unknown> {
  return useMemo(
    () =>
      positionalShadowUserData(
        positionalShadowDeclaration({
          shadow_normal_bias,
          shadow_blur,
          light_size,
          shadow_bias,
          shadow_transmittance_bias,
        })
      ),
    [shadow_normal_bias, shadow_blur, light_size, shadow_bias, shadow_transmittance_bias]
  );
}
