import { installChunkEdits } from '../shaderPatch/chunkPatch.js';
import { installLitUniform } from '../../shaders/uniforms/litUniform.js';
import { installNormalRoughnessPrepass } from '../screenSpaceEffects/prepassChunk.js';
import { SCREEN_SPACE_READ } from '../screenSpaceEffects/screenSpaceState.js';
import { indirectLightSlot, SSIL_UNIFORM } from './ssilUniforms.js';

const { light } = SSIL_UNIFORM;

const SSIL_PARS = /* glsl */ `
uniform highp sampler2D ${light};
`;

/** `diffuseColor` is Godot's albedo less its later metallic share (`scene_forward_clustered.glsl:2949`). */
const SSIL_FOLD = /* glsl */ `
#if defined( STANDARD )

	if ( ${SCREEN_SPACE_READ.showsIndirectLight} > 0.5 ) {
		vec4 godotSsil = texelFetch( ${light}, godotResultTexel( ${light} ), 0 );
		reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * ( 1.0 - godotSsil.a ) + godotSsil.rgb * material.diffuseColor;
	}

#endif
`;

/** Folds the light into each later lit program (`scene_forward_clustered.glsl:2167-2175`). Idempotent. */
export function installGodotScreenSpaceIndirectLighting(): boolean {
  const isPatched = installChunkEdits({
    mark: SSIL_FOLD,
    patch: 'screen-space indirect lighting',
    append: { lights_physical_pars_fragment: SSIL_PARS, aomap_fragment: SSIL_FOLD },
    requires: [installNormalRoughnessPrepass],
  });
  if (isPatched) installLitUniform(light, indirectLightSlot);
  return isPatched;
}
