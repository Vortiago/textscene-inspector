/**
 * Godot's screen-space reflection in three's physical lighting: the colour pass lays the traced
 * reflection over the indirect specular, after Godot's occlusion of a reflection
 * (`scene_forward_clustered.glsl:2177-2208`).
 */

import { SSR_ROUGHNESS_FADE } from '../../godot/rendering/forwardClustered.js';
import { installChunkEdits } from '../shaderPatch/chunkPatch.js';
import { installLitUniform } from '../../shaders/uniforms/litUniform.js';
import { installGodotIndirectSpecular } from '../godotIndirectSpecular.js';
import { installNormalRoughnessPrepass } from '../screenSpaceEffects/prepassChunk.js';
import { SCREEN_SPACE_READ } from '../screenSpaceEffects/screenSpaceState.js';
import { mipLevelSlot, reflectionSlot, SHOWS_RESOLVED_REFLECTION, SSR_UNIFORM } from './ssrUniforms.js';

const { reflection, mipLevel } = SSR_UNIFORM;

/** Godot's read of the reflection at the fragment's pixel (`:2179-2204`), when the render shows one. */
const SSR_FUNCTIONS = /* glsl */ `
uniform highp sampler2D ${reflection};
uniform highp sampler2D ${mipLevel};
float godotSsrRoughnessFade( float roughness ) {
	return smoothstep( 0.0, 1.0, 1.0 - clamp( ( roughness - ${SSR_ROUGHNESS_FADE.start} ) / ( ${SSR_ROUGHNESS_FADE.end} - ${SSR_ROUGHNESS_FADE.start} ), 0.0, 1.0 ) );
}

vec4 godotScreenSpaceReflection( float roughness ) {
	bool resolve_ssr = ${SCREEN_SPACE_READ.showsReflection} > ${SHOWS_RESOLVED_REFLECTION - 0.5};
	vec2 screen_uv = ( vec2( godotResultTexel( ${reflection} ) ) + 0.5 ) / vec2( textureSize( ${reflection}, 0 ) );
	float ssr_mip_level = 0.0;
	if ( resolve_ssr ) {
		ssr_mip_level = textureLod( ${mipLevel}, screen_uv, 0.0 ).x;
		ssr_mip_level *= 14.0;
	}
	vec4 ssr = textureLod( ${reflection}, screen_uv, ssr_mip_level );
	if ( resolve_ssr ) {
		const vec3 rec709_luminance_weights = vec3( 0.2126, 0.7152, 0.0722 );
		ssr.rgb /= 1.0 - dot( ssr.rgb, rec709_luminance_weights );
	}
	return ssr * godotSsrRoughnessFade( roughness );
}
`;

/**
 * Premultiplied, over the indirect specular, which the base layer's weights then scale (`:2207`).
 * Only while a render shows its reflection: the alpha pass and an untraced render read none.
 */
const SSR_FOLD = /* glsl */ `
#if defined( STANDARD )

	if ( ${SCREEN_SPACE_READ.showsReflection} > 0.5 ) {
		vec4 godotSsr = godotScreenSpaceReflection( material.godotRoughness );
		reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * ( 1.0 - godotSsr.a ) + godotIndirectSpecular( godotSsr.rgb, material );
	}

#endif
`;

/**
 * Lays the reflection in every physical program compiled after the call, and gives every lit
 * material the reflection it reads. A second call changes nothing.
 */
export function installGodotScreenSpaceReflection(): boolean {
  const isPatched = installChunkEdits({
    mark: SSR_FOLD,
    patch: 'screen-space reflection',
    // After Godot's occlusion of a reflection, which `installGodotIndirectSpecular` appends.
    append: { lights_physical_pars_fragment: SSR_FUNCTIONS, aomap_fragment: SSR_FOLD },
    requires: [installGodotIndirectSpecular, installNormalRoughnessPrepass],
  });
  if (isPatched) {
    installLitUniform(reflection, reflectionSlot);
    installLitUniform(mipLevel, mipLevelSlot);
  }
  return isPatched;
}
