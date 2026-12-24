import { LIGHT_3D_DEFAULTS, OmniShadowMode } from '../../../godot/scene/light.js';
import type { PositionalShadowDeclaration } from './declaration.js';

/** The properties that set an omni or spot light's shadow. */
export interface PositionalShadowProperties {
  readonly shadow_normal_bias?: number;
  readonly shadow_blur?: number;
  readonly light_size?: number;
  readonly shadow_caster_mask?: number;
  readonly light_cull_mask?: number;
  readonly shadow_bias?: number;
  readonly shadow_transmittance_bias?: number;
  readonly omni_shadow_mode?: number;
}

export function positionalShadowDeclaration(
  properties: PositionalShadowProperties,
  qualityRadius: number
): PositionalShadowDeclaration {
  return {
    ...(properties.light_cull_mask !== undefined && { cullMask: properties.light_cull_mask }),
    ...(properties.shadow_caster_mask !== undefined && { casterMask: properties.shadow_caster_mask }),
    normalBias: properties.shadow_normal_bias ?? LIGHT_3D_DEFAULTS.shadowNormalBias,
    qualityRadius,
    ...(properties.shadow_bias !== undefined && { bias: properties.shadow_bias }),
    blur: properties.shadow_blur ?? LIGHT_3D_DEFAULTS.shadowBlur,
    transmittanceBias: properties.shadow_transmittance_bias ?? LIGHT_3D_DEFAULTS.shadowTransmittanceBias,
    ...(properties.omni_shadow_mode === OmniShadowMode.DUAL_PARABOLOID && { isDualParaboloid: true }),
  };
}
