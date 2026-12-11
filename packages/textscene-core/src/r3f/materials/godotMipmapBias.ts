import * as THREE from 'three';
import type { ProgramInjection } from '../materialProgramInputs';
import { rewrittenShader, rewrittenThroughChunks } from '../programEdit/chunkPatch';
import { hasChangingBacking } from '../../shaders/uniforms/changingBacking.js';
import { samplesMipChain } from '../../resources/textures/godotTextureFilter';
import { viewportMipmapBias } from '../../shaders/uniforms/viewportMipmapBias.js';

const BIAS_UNIFORM = 'godotMipmapBias';
const SAMPLE_HELPER = 'godotMipmapBiased';
const GRADIENT_SAMPLE_HELPER = 'godotMipmapBiasedGrad';

/**
 * The slots Godot's materials read through the viewport's samplers, under three's names: a
 * StandardMaterial3D's textures and the ones a glTF import adds. A lightmap has a sampler of its own,
 * and the displacement map is a vertex read.
 */
const BIASED_SLOTS = [
  'map',
  'alphaMap',
  'aoMap',
  'emissiveMap',
  'metalnessMap',
  'roughnessMap',
  'normalMap',
  'anisotropyMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularColorMap',
  'specularIntensityMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
] as const;

const BIASED_SAMPLES = new RegExp(
  String.raw`(?:texture2D|textureGrad)\(\s*(${BIASED_SLOTS.join('|')})\s*,`,
  'g'
);

const SAMPLER_FUNCTION = /* glsl */ `
uniform float ${BIAS_UNIFORM};
vec4 ${SAMPLE_HELPER}( sampler2D sampler, vec2 uv ) {
	return texture2D( sampler, uv, ${BIAS_UNIFORM} );
}
vec4 ${GRADIENT_SAMPLE_HELPER}( sampler2D sampler, vec2 uv, vec2 uvDx, vec2 uvDy ) {
	float scale = exp2( ${BIAS_UNIFORM} );
	return textureGrad( sampler, uv, uvDx * scale, uvDy * scale );
}
`;

/** `source` with every biased slot's sample routed through the helper. */
function biasedSamples(source: string): string {
  return rewrittenShader(source, BIASED_SAMPLES, (read, slot) => {
    const helper = read.startsWith('textureGrad') ? GRADIENT_SAMPLE_HELPER : SAMPLE_HELPER;
    return `${helper}( ${slot},`;
  });
}

const GODOT_MIPMAP_BIAS: ProgramInjection = {
  cacheKey: 'godot-mipmap-bias',
  onBeforeCompile(shader) {
    shader.uniforms[BIAS_UNIFORM] = viewportMipmapBias;
    // `onBeforeCompile` sees a chunk's `#include`, not its samples.
    shader.fragmentShader = SAMPLER_FUNCTION + rewrittenThroughChunks(shader.fragmentShader, biasedSamples);
  },
};

/** The `userData` key of a material that draws through a viewport's 3D samplers. */
const VIEWPORT_SAMPLERS_KEY = 'godotViewportSamplers';

/**
 * The `userData` a 3D material records, so the bias reaches it. A canvas item draws through
 * the default samplers, which carry none.
 */
export function viewportSamplersUserData(): Record<string, unknown> {
  return { [VIEWPORT_SAMPLERS_KEY]: true };
}

/** What the bias reads of a material, or of the props that build one: its `userData` and its texture slots. */
type MaterialBiasState = { userData?: unknown } & Partial<
  Record<(typeof BIASED_SLOTS)[number], THREE.Texture | null>
>;

/**
 * The injection a material's state asks for: the bias, when it records the viewport samplers and a
 * biased slot samples a mip chain. A material without a mip chain is not changed by a bias.
 * @perFrame
 */
export function mipmapBiasInjection(state: MaterialBiasState): ProgramInjection | undefined {
  const { userData } = state;
  if (typeof userData !== 'object' || userData === null) return undefined;
  if ((userData as Record<string, unknown>)[VIEWPORT_SAMPLERS_KEY] !== true) return undefined;
  // Indexed, not `.some`: no closure per material per render.
  for (let i = 0; i < BIASED_SLOTS.length; i++) {
    const texture = state[BIASED_SLOTS[i]!];
    if (
      texture?.isTexture === true &&
      (hasChangingBacking(texture) ? texture.maySampleMipChain : samplesMipChain(texture))
    )
      return GODOT_MIPMAP_BIAS;
  }
  return undefined;
}
