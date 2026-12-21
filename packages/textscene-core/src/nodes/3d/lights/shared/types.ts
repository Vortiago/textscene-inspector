/** Light node data shared by every light type. */

/** Properties every light type has. */
export interface BaseLightProperties {
  /** `editor_only`: the light gives light only in the editor (`light_3d.cpp:287-288`). */
  editor_only: boolean;

  /** `layers`, the VisualInstance3D render mask a ReflectionProbe's `cull_mask` tests. */
  layers: number;

  /** Godot Color. */
  light_color: string;

  light_energy: number;
  light_temperature?: number;
  /** PARAM_INTENSITY, in lux for the sun and lumens for local lights. */
  light_intensity?: number;

  /** The render layers of the instances the light lights. */
  light_cull_mask: number;

  /** `Light3D::BakeMode`: a Static light is baked into a lightmap, which then skips it. */
  light_bake_mode: number;

  /** Subtract light instead of adding it (optional). */
  light_negative?: boolean;

  /** Specular contribution multiplier 0-1 (optional) */
  light_specular?: number;

  /** Energy multiplier for this light inside volumetric fog (optional) */
  light_volumetric_fog_energy?: number;

  shadow_enabled: boolean;

  /** Shadow bias to prevent artifacts (optional) */
  shadow_caster_mask?: number;
  shadow_bias?: number;

  /** Shadow edge softness: Godot 3D lights write shadow_blur, not shadow_filter (optional). */
  shadow_blur?: number;

  /** How dark the shadow is, 0-1 (optional). */
  shadow_opacity?: number;
}

/** The base plus normal bias, for the light types whose shadow reads it. */
export interface BaseLightWithNormalBias extends BaseLightProperties {
  /** Shadow normal bias (optional) */
  shadow_normal_bias?: number;
}

/**
 * The base plus the distance fade, which every positional light draws (4.7.2
 * `light_storage.cpp:1013-1028`). A DirectionalLight3D hides it (`light_3d.cpp:575`).
 */
export interface PositionalLightProperties extends BaseLightWithNormalBias {
  /** The light's size in metres, which softens its shadow (optional). */
  light_size?: number;

  shadow_transmittance_bias?: number;

  /** The raw `light_projector` texture reference, which the light multiplies its colour by. */
  light_projector?: string;

  distance_fade_enabled?: boolean;

  /** Camera distance where the light starts to fade (optional). */
  distance_fade_begin?: number;

  /** Camera distance where the shadow starts to fade (optional). */
  distance_fade_shadow?: number;

  /** Distance over which the light and the shadow fade out (optional). */
  distance_fade_length?: number;
}
