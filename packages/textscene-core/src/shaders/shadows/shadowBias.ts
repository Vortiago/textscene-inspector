import { LIGHT_3D_DEFAULTS, SPOT_LIGHT_3D_DEFAULTS } from '../../godot/scene/light';
import {
  positionalSoftShadowScale,
  spotShadowDepthBias,
} from '../../godot/rendering/lights/positionalShadow';

/** Exact: `bias_scale` cancels in normalised depth (`light_storage.cpp:723`, `:2348`). */
export function directionalShadowBias(shadowBias: number, softShadowScale: number): number {
  return -(shadowBias / 100) * softShadowScale;
}

/** Per world unit of a split's depth range, unscaled (`rasterizer_scene_gles3.cpp:2137`). */
export function compatibilityCasterBias(shadowBias: number): number {
  return shadowBias / 100;
}

/** Per world unit of a split's depth range, which `bias_scale` holds (`light_storage.cpp:725`). */
export function directionalTransmittanceBias(transmittanceBias: number, softShadowScale: number): number {
  return (transmittanceBias / 100) * softShadowScale;
}

/** In world units, scaled by `soft_shadow_scale` in the spot branch alone (`light_storage.cpp:973`). */
export function omniShadowBias(shadowBias: number | undefined): number {
  return shadowBias ?? LIGHT_3D_DEFAULTS.shadowBias;
}

/** The properties a spot light's depth bias reads. */
export interface SpotBiasProperties {
  readonly shadow_bias?: number;
  readonly shadow_blur?: number;
  readonly light_size?: number;
}

/** In Godot's reversed clip depth, which the volumetric fog's spot lookup reads (`fogLights.ts`). */
export function spotShadowBias(
  { shadow_bias, shadow_blur, light_size }: SpotBiasProperties,
  qualityRadius: number
): number {
  const scale = positionalSoftShadowScale(
    light_size ?? SPOT_LIGHT_3D_DEFAULTS.size,
    shadow_blur ?? SPOT_LIGHT_3D_DEFAULTS.shadowBlur,
    qualityRadius
  );
  return spotShadowDepthBias(shadow_bias ?? SPOT_LIGHT_3D_DEFAULTS.shadowBias, scale);
}
