import { installChunkEdits, type ChunkEdit } from '../shaderPatch/chunkPatch.js';
import { installLitUniform } from '../../shaders/uniforms/litUniform.js';
import { SCREEN_UNIFORM, screenSlot } from './refractionScreen.js';

type RefractionChunk = 'transmission_pars_fragment' | 'transmission_fragment';

/** `albedo.a * albedo_tex.a`: the opacity times the map and vertex-colour alpha, before a cut resets it. */
const ALBEDO_ALPHA = 'godotRefractionAlbedoAlpha';

const CAPTURED_ALBEDO_ALPHA = /* glsl */ `
#ifdef USE_TRANSMISSION
	float ${ALBEDO_ALPHA} = diffuseColor.a;
#endif
`;

// The copy holds the frame's rows, as three's projection places `fragCoord`.
const GODOT_REFRACTION_SAMPLE = `return textureLod( ${SCREEN_UNIFORM}, fragCoord.xy, roughness * 8.0 );`;

/**
 * `ROUGHNESS` as Godot's refraction reads it: the material's roughness as the fragment writes it,
 * before the limiter and before the decals mix theirs in (`scene_forward_clustered.glsl:1635`).
 */
const MATERIAL_ROUGHNESS = 'godotRefractionRoughness';

const CAPTURED_ROUGHNESS = /* glsl */ `
#ifdef USE_TRANSMISSION
	float ${MATERIAL_ROUGHNESS} = roughnessFactor;
#endif
`;

/**
 * The blur takes its own roughness, so three's Fresnel on the refraction keeps `material.roughness`.
 */
const REFRACTION_EDITS: readonly ChunkEdit<RefractionChunk>[] = [
  {
    chunk: 'transmission_pars_fragment',
    three: 'uniform sampler2D transmissionSamplerMap;',
    godot: `uniform sampler2D transmissionSamplerMap;\n\tuniform sampler2D ${SCREEN_UNIFORM};`,
  },
  {
    chunk: 'transmission_pars_fragment',
    three: 'float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );',
    godot: '',
  },
  {
    chunk: 'transmission_pars_fragment',
    three: 'return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );',
    godot: GODOT_REFRACTION_SAMPLE,
  },
  {
    chunk: 'transmission_pars_fragment',
    three: 'const in float roughness, const in vec3 diffuseColor,',
    godot: `const in float roughness, const in float ${MATERIAL_ROUGHNESS}, const in vec3 diffuseColor,`,
  },
  {
    chunk: 'transmission_pars_fragment',
    three: 'getTransmissionSample( refractionCoords, roughness, iors[ i ] );',
    godot: `getTransmissionSample( refractionCoords, ${MATERIAL_ROUGHNESS}, iors[ i ] );`,
  },
  {
    chunk: 'transmission_pars_fragment',
    three: 'getTransmissionSample( refractionCoords, roughness, ior );',
    godot: `getTransmissionSample( refractionCoords, ${MATERIAL_ROUGHNESS}, ior );`,
  },
  {
    chunk: 'transmission_fragment',
    three: 'material.transmission = transmission;',
    // `ref_amount`, then `ALPHA = 1.0` (`material.cpp:1821`, `:1833`).
    godot: `material.transmission = transmission * ( 1.0 - ${ALBEDO_ALPHA} );\n\tdiffuseColor.a = 1.0;`,
  },
  {
    chunk: 'transmission_fragment',
    three:
      'material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );',
    godot: '',
  },
  {
    chunk: 'transmission_fragment',
    three: 'n, v, material.roughness,',
    godot: `n, v, material.roughness, ${MATERIAL_ROUGHNESS},`,
  },
];

/** Replaces three's refraction read with Godot's. A second call changes nothing. */
export function installGodotRefraction(): boolean {
  const isPatched = installChunkEdits({
    edits: REFRACTION_EDITS,
    append: { roughnessmap_fragment: CAPTURED_ROUGHNESS, color_fragment: CAPTURED_ALBEDO_ALPHA },
    mark: GODOT_REFRACTION_SAMPLE,
    patch: 'refraction',
  });
  if (isPatched) installLitUniform(SCREEN_UNIFORM, screenSlot);
  return isPatched;
}
