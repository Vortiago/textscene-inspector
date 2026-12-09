/**
 * Godot's screen-space indirect lighting in three's physical lighting: the colour pass folds the
 * light at its own pixel into the ambient light, after the occlusion (`scene_forward_clustered.glsl:2167-2175`).
 */

import { installChunkEdits } from '../shaderPatch/chunkPatch.js';
import { installLitUniform } from '../shaderPatch/litUniform.js';
import { installNormalRoughnessPrepass } from '../screenSpaceEffects/prepassChunk.js';
import { SCREEN_SPACE_READ } from '../screenSpaceEffects/screenSpaceState.js';
import { indirectLightSlot, SSIL_UNIFORM } from './ssilUniforms.js';

const { light } = SSIL_UNIFORM;

const SSIL_PARS = /* glsl */ `
uniform highp sampler2D ${light};
`;

/**
 * Godot's `ambient_light` holds the albedo here, and loses the metallic share later (`:2949`), as
 * three's `diffuseColor` does. The light is full size, so Godot's linear read at the pixel is the texel.
 */
const SSIL_FOLD = /* glsl */ `
#if defined( STANDARD )

	if ( ${SCREEN_SPACE_READ.showsIndirectLight} > 0.5 ) {
		vec4 godotSsil = texelFetch( ${light}, godotResultTexel( ${light} ), 0 );
		reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * ( 1.0 - godotSsil.a ) + godotSsil.rgb * material.diffuseColor;
	}

#endif
`;

/**
 * Folds the light into every physical program compiled after the call, and gives every lit
 * material the light it reads. A second call changes nothing.
 */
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
