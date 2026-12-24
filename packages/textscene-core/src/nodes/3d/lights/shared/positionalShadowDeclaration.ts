import { useMemo } from 'react';
import { positionalShadowUserData } from '../../../../shaders/shadows/positional/declaration';
import {
  positionalShadowDeclaration,
  type PositionalShadowProperties,
} from '../../../../shaders/shadows/positional/godotShadowDeclaration';
import { useProjectSettings } from '../../../../r3f/contexts/ProjectSettingsContext';

/** The light's `userData`, rebuilt only when a value the declaration reads changes. */
export function usePositionalShadowUserData({
  light_cull_mask,
  shadow_caster_mask,
  shadow_normal_bias,
  shadow_blur,
  shadow_bias,
  shadow_transmittance_bias,
  omni_shadow_mode,
}: PositionalShadowProperties): Record<string, unknown> {
  const qualityRadius = useProjectSettings().shadows.positionalQuality.radius;
  return useMemo(
    () =>
      positionalShadowUserData(
        positionalShadowDeclaration(
          {
            light_cull_mask,
            shadow_caster_mask,
            shadow_normal_bias,
            shadow_blur,
            shadow_bias,
            shadow_transmittance_bias,
            omni_shadow_mode,
          },
          qualityRadius
        )
      ),
    [
      light_cull_mask,
      shadow_caster_mask,
      shadow_normal_bias,
      shadow_blur,
      shadow_bias,
      shadow_transmittance_bias,
      omni_shadow_mode,
      qualityRadius,
    ]
  );
}
