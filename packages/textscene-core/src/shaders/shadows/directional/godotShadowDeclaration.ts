import { DIRECTIONAL_LIGHT_3D_DEFAULTS } from '../../../godot/scene/light';
import {
  directionalShadowSplitCount,
  pancakesCasters,
  sharesDirectionalShadowAtlas,
} from '../../../godot/rendering/lights/directionalShadow';
import { directionalLightLightsSurfaces } from '../../../godot/rendering/lights/directionalLightSkyMode';
import { softShadowScale } from '../../../godot/rendering/lights/softShadowScale';
import {
  drawsDirectionalSoftShadow,
  softShadowAngle,
} from '../../../godot/rendering/lights/directionalSoftShadow';
import type { DirectionalShadowDeclaration } from './declaration.js';
import type { RenderingMethod } from '../../preprocessor/renderingMethod.js';
import {
  compatibilityCasterBias,
  directionalShadowBias,
  directionalTransmittanceBias,
} from '../shadowBias.js';

/** The properties a DirectionalLight3D's shadow reads, by their Godot names. */
export interface DirectionalShadowProperties {
  readonly shadow_enabled: boolean;
  readonly shadow_bias?: number;
  readonly shadow_blur?: number;
  readonly shadow_normal_bias?: number;
  readonly shadow_transmittance_bias?: number;
  readonly light_angular_distance?: number;
  readonly sky_mode?: number;
  readonly directional_shadow_mode?: number;
  readonly directional_shadow_split_1?: number;
  readonly directional_shadow_split_2?: number;
  readonly directional_shadow_split_3?: number;
  readonly directional_shadow_blend_splits?: boolean;
  readonly directional_shadow_max_distance?: number;
  readonly directional_shadow_pancake_size?: number;
  readonly directional_shadow_fade_start?: number;
  readonly shadow_caster_mask?: number;
}

/** gl_compatibility: GLES3 biases the casters (`scene.glsl:794-797`) and never reads `pancake_shadows`. */
export function directionalShadowDeclaration(
  properties: DirectionalShadowProperties,
  renderingMethod: RenderingMethod,
  qualityRadius: number
): DirectionalShadowDeclaration {
  const isCompatibility = renderingMethod === 'gl_compatibility';
  const shadowBias = properties.shadow_bias ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowBias;
  const pancakeSize =
    properties.directional_shadow_pancake_size ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowPancakeSize;
  const angularDistance = properties.light_angular_distance ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.size;
  const skyMode = properties.sky_mode ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.skyMode;
  const shadowBlur = properties.shadow_blur ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowBlur;
  const filterRadius = softShadowScale(shadowBlur, angularDistance, qualityRadius);
  return {
    maxDistance:
      properties.directional_shadow_max_distance ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowMaxDistance,
    pancakeSize,
    flattensNearCasters: !isCompatibility && pancakesCasters(pancakeSize),
    fadeStart: properties.directional_shadow_fade_start ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowFadeStart,
    depthBias: isCompatibility ? 0 : directionalShadowBias(shadowBias, filterRadius),
    casterBias: isCompatibility ? compatibilityCasterBias(shadowBias) : 0,
    normalBias: properties.shadow_normal_bias ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowNormalBias,
    transmittanceBias: directionalTransmittanceBias(
      properties.shadow_transmittance_bias ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowTransmittanceBias,
      filterRadius
    ),
    filterRadius,
    softShadowAngle: softShadowAngle(angularDistance),
    drawsSoftShadow: drawsDirectionalSoftShadow({
      angularDistance,
      shadowEnabled: properties.shadow_enabled,
      shadowBlur,
      lightsSurfaces: directionalLightLightsSurfaces(skyMode),
    }),
    splitCount: directionalShadowSplitCount(
      properties.directional_shadow_mode ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowMode
    ),
    splitOffsets: [
      properties.directional_shadow_split_1 ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowSplitOffsets[0],
      properties.directional_shadow_split_2 ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowSplitOffsets[1],
      properties.directional_shadow_split_3 ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.shadowSplitOffsets[2],
    ],
    blendSplits: properties.directional_shadow_blend_splits ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.blendSplits,
    sharesAtlas: sharesDirectionalShadowAtlas(properties.shadow_enabled, skyMode),
    ...(properties.shadow_caster_mask !== undefined && { casterMask: properties.shadow_caster_mask }),
  };
}
