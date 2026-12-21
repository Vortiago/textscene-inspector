/** Parsing shared by the light nodes. */

import { lastIntensityName } from './intensity.js';
import type { BaseLightProperties, BaseLightWithNormalBias, PositionalLightProperties } from './types';
import {
  floatOr,
  intOr,
  parseOptionalBool,
  parseOptionalFloat,
  parseOptionalInt,
} from '../../../../parser/valueParsers';
import { boolSlotValue } from '../../../../godot/variant/variantBool.js';
import { parseVisualLayers } from '../../visualinstance3d/parser';
import { LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';

/** A scene light starts at energy 1, an imported light at its glTF intensity. */
export function parseLightStrength(properties: Readonly<Record<string, string>>, defaultEnergy: number) {
  const intensity =
    lastIntensityName(properties) === 'light_intensity_lux'
      ? properties.light_intensity_lux
      : properties.light_intensity_lumens;
  return {
    light_cull_mask: parseOptionalInt(properties.light_cull_mask, 'uint32') ?? LIGHT_3D_DEFAULTS.cullMask,
    light_color: properties.light_color || LIGHT_3D_DEFAULTS.color,
    light_temperature: parseOptionalFloat(properties.light_temperature),
    light_intensity: parseOptionalFloat(intensity),
    light_energy: floatOr(properties.light_energy, defaultEnergy, 'light_energy'),
    light_negative: parseOptionalBool(properties.light_negative),
  };
}

/** The colour, energy and shadow properties every light type shares. */
function parseBaseLightProperties(properties: Record<string, string>): BaseLightProperties {
  return {
    ...parseLightStrength(properties, LIGHT_3D_DEFAULTS.energy),
    layers: parseVisualLayers(properties),
    editor_only: boolSlotValue(properties.editor_only) === true,
    light_bake_mode: intOr(properties.light_bake_mode, LIGHT_3D_DEFAULTS.bakeMode, 'light_bake_mode'),
    light_specular: parseOptionalFloat(properties.light_specular),
    light_volumetric_fog_energy: parseOptionalFloat(properties.light_volumetric_fog_energy),
    shadow_enabled: boolSlotValue(properties.shadow_enabled) === true,
    shadow_caster_mask: parseOptionalInt(properties.shadow_caster_mask, 'uint32'),
    shadow_bias: parseOptionalFloat(properties.shadow_bias),
    shadow_blur: parseOptionalFloat(properties.shadow_blur),
    shadow_opacity: parseOptionalFloat(properties.shadow_opacity),
  };
}

/** The shared properties plus shadow_normal_bias, for the light types whose shadow reads it. */
export function parseBaseLightWithNormalBias(properties: Record<string, string>): BaseLightWithNormalBias {
  return {
    ...parseBaseLightProperties(properties),
    shadow_normal_bias: parseOptionalFloat(properties.shadow_normal_bias),
  };
}

/** The shared properties plus the size and the distance fade, for an omni, spot or area light. */
export function parsePositionalLightProperties(
  properties: Record<string, string>
): PositionalLightProperties {
  return {
    ...parseBaseLightWithNormalBias(properties),
    light_size: parseOptionalFloat(properties.light_size),
    shadow_transmittance_bias: parseOptionalFloat(properties.shadow_transmittance_bias),
    light_projector: properties.light_projector,
    distance_fade_enabled: parseOptionalBool(properties.distance_fade_enabled),
    distance_fade_begin: parseOptionalFloat(properties.distance_fade_begin),
    distance_fade_shadow: parseOptionalFloat(properties.distance_fade_shadow),
    distance_fade_length: parseOptionalFloat(properties.distance_fade_length),
  };
}
