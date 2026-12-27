import { FogMode } from '../../godot/rendering/environment/depthFog.js';
import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { DEFAULT_SHADOW_QUALITY, type ShadowQuality } from '../../godot/rendering/lights/softShadowKernel.js';
import { PackedSpecialisationBit } from '../../godot/rendering/sceneSpecialisation.js';
import type { Binding } from '../uniforms/bindingTable.js';
import type { SpatialScene } from './spatialBindings.js';

/** render_forward_clustered.cpp:4980-4983 */
const shadowSampleBits = (positional: ShadowQuality, directional: ShadowQuality) =>
  (positional.softShadowSamples << 8) |
  (positional.penumbraShadowSamples << 14) |
  (directional.softShadowSamples << 20) |
  (directional.penumbraShadowSamples << 26);

const PACKED_0 = 'pso_sc_packed_0';

export const DIRECTIONAL_LIGHT_LIMIT = 'sc_directional_light_limit';
export const DRAWS_POSITIONAL_LIGHTS = 'sc_draws_positional_lights';

/** A pass flag in Godot, not a constant (`render_forward_clustered.cpp:436`). */
export const COLOR_PASS_LIGHTMAP = 'color_pass_lightmap';

/** A scene with no decals reads no decal atlas, as Godot's mobile `sc_decals` folds. */
const DRAWS_DECALS = 'sc_draws_decals';

/** A scene with no probes reads no reflection atlas, as Godot's mobile `sc_reflection_probes` folds. */
const DRAWS_REFLECTION_PROBES = 'sc_draws_reflection_probes';

/** As `_update_shader_quality_settings` folds them in (`render_forward_clustered.cpp:4968-4987`). */
export interface ShaderQuality {
  /** A `rendering/textures/decals/filter` with mipmaps. */
  readonly decalsUseMipmaps: boolean;
  /** `rendering/lightmapping/lightmap_gi/use_bicubic_filter`. */
  readonly usesLightmapBicubicFilter: boolean;
  /** A light projector filter with mipmaps (`render_forward_clustered.cpp:4975-4978`). */
  readonly projectorsUseMipmaps: boolean;
  /** `directional_shadow/soft_shadow_filter_quality`, Soft Low when left out. */
  readonly directionalShadows?: ShadowQuality;
  /** `positional_shadow/soft_shadow_filter_quality` of omni, spot and area lights, Soft Low when left out. */
  readonly positionalShadows?: ShadowQuality;
}

/** Godot's project defaults: linear mipmapped decals and projectors, bicubic lightmaps, Soft Low shadows. */
export const GODOT_SHADER_QUALITY: ShaderQuality = {
  decalsUseMipmaps: true,
  projectorsUseMipmaps: true,
  usesLightmapBicubicFilter: true,
  directionalShadows: DEFAULT_SHADOW_QUALITY,
  positionalShadows: DEFAULT_SHADOW_QUALITY,
};

const qualityBits = ({
  decalsUseMipmaps,
  usesLightmapBicubicFilter,
  projectorsUseMipmaps,
  directionalShadows = DEFAULT_SHADOW_QUALITY,
  positionalShadows = DEFAULT_SHADOW_QUALITY,
}: ShaderQuality) =>
  shadowSampleBits(positionalShadows, directionalShadows) |
  (projectorsUseMipmaps ? PackedSpecialisationBit.PROJECTOR_USE_MIPMAPS : 0) |
  (decalsUseMipmaps ? PackedSpecialisationBit.DECAL_USE_MIPMAPS : 0) |
  (usesLightmapBicubicFilter ? PackedSpecialisationBit.USE_LIGHTMAP_BICUBIC_FILTER : 0);

/** The values a transpiled material starts at, before a frame writes the fog bit. */
export const PACKED_SPECIALISATION_DEFAULTS: ReadonlyMap<string, number> = new Map([
  [PACKED_0, qualityBits(GODOT_SHADER_QUALITY) >>> 0],
]);

/** What the packed constants read from a render. */
export interface SpecialisedRender extends Pick<
  SpatialScene,
  | 'fog'
  | 'directionalLights'
  | 'holdsAtMostOneSun'
  | 'sky'
  | 'screenSpaceEffects'
  | 'volumetricFog'
  | 'holdsDecals'
  | 'heldLights'
  | 'quality'
> {
  /** Required, unlike `holdsDecals`: left out, a surface that binds probes would silently reflect none. */
  readonly holdsReflectionProbes: boolean;
  /** Whether a directional light of the render draws a soft shadow (`light_storage.cpp:680-686`). */
  readonly drawsDirectionalSoftShadows: boolean;
  /** Only an opaque draw reads a lightmap (`render_forward_clustered.cpp:985`). */
  readonly usesLightmap?: boolean;
  /** The lights the drawn instance pairs with (`render_forward_clustered.cpp:426-427`). */
  readonly pairedLights?: PairedLights;
  /** Whether the render shows an area light (4.7.2 `render_forward_clustered.cpp:2185`). */
  readonly drawsAreaLights?: boolean;
}

/** Every field of a render, so a surface that leaves one out fails to type-check, not to draw. */
export type EverySpecialisedField = {
  [Field in keyof Required<SpecialisedRender>]: SpecialisedRender[Field];
};

/** The light types a scene holds, shown in the render or not, so a flickering light changes no program. */
export interface HeldLights {
  readonly omni: boolean;
  readonly spot: boolean;
}

/** Whether a light an instance pairs with has a size or a projector (`renderer_scene_cull.cpp:198-211`). */
export interface PairedLights {
  readonly hasSoftShadows: boolean;
  readonly hasProjector: boolean;
}

/** The first packed specialisation constant: one program for each value. */
export const PACKED_SPECIALISATIONS: readonly Binding<SpecialisedRender>[] = [
  {
    uniform: PACKED_0,
    godot: 'render_forward_clustered.cpp:428, 2084, 4980-4983',
    value: ({ fog, drawsDirectionalSoftShadows, quality = GODOT_SHADER_QUALITY, pairedLights }) =>
      (qualityBits(quality) |
        (pairedLights?.hasSoftShadows ? PackedSpecialisationBit.USE_LIGHT_SOFT_SHADOWS : 0) |
        (pairedLights?.hasProjector ? PackedSpecialisationBit.USE_LIGHT_PROJECTOR : 0) |
        (drawsDirectionalSoftShadows ? PackedSpecialisationBit.USE_DIRECTIONAL_SOFT_SHADOWS : 0) |
        (fog?.mode === FogMode.DEPTH ? PackedSpecialisationBit.USE_DEPTH_FOG : 0)) >>>
      0,
  },
  {
    uniform: COLOR_PASS_LIGHTMAP,
    godot: 'render_forward_clustered.cpp:435-436',
    value: ({ usesLightmap = false }) => usesLightmap,
  },
  {
    uniform: DRAWS_DECALS,
    godot: 'render_forward_mobile.cpp:2370',
    value: ({ holdsDecals = false }) => holdsDecals,
  },
  {
    uniform: DRAWS_REFLECTION_PROBES,
    godot: 'render_forward_mobile.cpp:2369',
    value: ({ holdsReflectionProbes }) => holdsReflectionProbes,
  },
  {
    uniform: DIRECTIONAL_LIGHT_LIMIT,
    godot: 'scene_forward_clustered.glsl:2282,2525',
    value: ({ holdsAtMostOneSun, directionalLights }) =>
      holdsAtMostOneSun === true && directionalLights.length <= 1 ? 1 : MAX_DIRECTIONAL_LIGHTS,
  },
  {
    uniform: DRAWS_POSITIONAL_LIGHTS,
    godot: 'scene_forward_clustered.glsl:555-607,2652-2728',
    value: ({ heldLights }) => heldLights?.omni !== false || heldLights.spot !== false,
  },
];
