/**
 * A light's three intensity, shadow intensity, specular amount and fog energy, from its Godot
 * energy, sign, shadow opacity, `light_specular` and `light_volumetric_fog_energy`.
 */

import {
  correlatedLightColor,
  DIRECTIONAL_LIGHT_3D_DEFAULTS,
  LIGHT_3D_DEFAULTS,
} from '../../../../godot/scene/light';
import { LIGHT_INTENSITY_SCALE } from '../../../../r3f/lightConstants';
import { parseColor, parseColorToHex } from '../../../../utils/colorParser';
import { godotColorToLinear } from '../../../../r3f/godotColor';
import type { BaseLightProperties } from './types';

/** `light_energy` with the sign of `light_negative`, as Godot's light buffer holds it (`light_storage.cpp:646`). */
export function signedLightEnergy(
  properties: Pick<BaseLightProperties, 'light_energy' | 'light_negative'>
): number {
  return properties.light_negative === true ? -properties.light_energy : properties.light_energy;
}

/**
 * three's intensity: a negative light subtracts, in three as in Godot. It holds no exposure: each
 * render scales it by its own (`sceneExposure.ts`).
 *
 * @canonical A light's intensity
 */
export function lightIntensity(
  properties: Pick<BaseLightProperties, 'light_energy' | 'light_negative' | 'light_intensity'>,
  type?: 'DirectionalLight3D' | 'OmniLight3D' | 'SpotLight3D' | 'AreaLight3D',
  physical = false
): number {
  const energy = signedLightEnergy(properties);
  // Only unitless energy cancels Lambert's 1/π (light_storage.cpp:647-658,867-885).
  if (!physical || !type) return energy * LIGHT_INTENSITY_SCALE;
  if (type === 'DirectionalLight3D')
    return energy * (properties.light_intensity ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.intensityLux);
  // The rectangular emitter radiates into a hemisphere (4.7.2 light_storage.cpp:1038).
  const solidAngle = type === 'OmniLight3D' ? 4 * Math.PI : type === 'AreaLight3D' ? 2 * Math.PI : Math.PI;
  return (energy * (properties.light_intensity ?? LIGHT_3D_DEFAULTS.intensityLumens)) / solidAngle;
}

// The renderer reads the combined sRGB colour back in linear space (light_3d.cpp:264-266).
export function lightColor(
  properties: Pick<BaseLightProperties, 'light_color' | 'light_temperature'>,
  physical: boolean
) {
  if (!physical) return parseColorToHex(properties.light_color);
  return godotColorToLinear(
    correlatedLightColor(parseColor(properties.light_color), properties.light_temperature)
  );
}

/**
 * The signed `light_energy` a three intensity holds, with the render's exposure in it.
 *
 * @canonical A light's Godot energy from its three intensity
 * @perFrame
 */
export function godotEnergyOfIntensity(intensity: number): number {
  return intensity / LIGHT_INTENSITY_SCALE;
}

/** three's `shadow.intensity` mixes towards unshadowed as Godot's `shadow_opacity` does (`scene_forward_lights_inc.glsl:577`). */
export function lightShadowOpacity(properties: Pick<BaseLightProperties, 'shadow_opacity'>): number {
  return properties.shadow_opacity ?? LIGHT_3D_DEFAULTS.shadowOpacity;
}

/** An omni or spot light's `specular_amount`: twice its `light_specular` (`light_storage.cpp:891`). */
export function positionalLightSpecularAmount(
  properties: Pick<BaseLightProperties, 'light_specular'>
): number {
  return (properties.light_specular ?? LIGHT_3D_DEFAULTS.specular) * 2;
}

/** A directional light's specular amount: its `light_specular` itself (`light_storage.cpp:665`). */
export function directionalLightSpecularAmount(
  properties: Pick<BaseLightProperties, 'light_specular'>
): number {
  return properties.light_specular ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.specular;
}

/** How strongly the light scatters into volumetric fog: its `light_volumetric_fog_energy`. */
export function lightFogEnergy(properties: Pick<BaseLightProperties, 'light_volumetric_fog_energy'>): number {
  return properties.light_volumetric_fog_energy ?? LIGHT_3D_DEFAULTS.volumetricFogEnergy;
}
