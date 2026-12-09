import { useMemo } from 'react';
import { positionalShadowUserData } from '../../../../shaders/shadows/positional/declaration';
import {
  positionalShadowDeclaration,
  type PositionalShadowProperties,
} from '../../../../shaders/shadows/positional/godotShadowDeclaration';

/** The light's `userData`, rebuilt only when a property the declaration reads changes. */
export function usePositionalShadowUserData({
  shadow_normal_bias,
  shadow_blur,
  light_size,
  shadow_bias,
  shadow_transmittance_bias,
  omni_shadow_mode,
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
          omni_shadow_mode,
        })
      ),
    [shadow_normal_bias, shadow_blur, light_size, shadow_bias, shadow_transmittance_bias, omni_shadow_mode]
  );
}
