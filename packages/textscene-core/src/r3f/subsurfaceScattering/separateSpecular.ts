import { installChunkEdits, type TextEdit } from '../shaderPatch/chunkPatch.js';
import { installFogComposite, FOG_VIEW_VARYING } from '../fog/fogComposite.js';
import { installNormalRoughnessPrepass } from '../screenSpaceEffects/prepassChunk.js';
import { SCREEN_SPACE_READ } from '../screenSpaceEffects/screenSpaceState.js';

/** The texel of `subsurf_scatter_texture` the strength scales by, 1 where a program reads none. */
export const SCATTERING_TEXEL = 'GODOT_SCATTERING_TEXEL';

/** Godot's specular buffer (`scene_forward_clustered.glsl:2957-2973`), its clearcoat in it (`:185`). */
const SPECULAR_OUTPUT = /* glsl */ `
	#ifndef ${SCATTERING_TEXEL}
		#define ${SCATTERING_TEXEL} 1.0
	#endif
	if ( ${SCREEN_SPACE_READ.drawsSpecular} > 0.5 ) {
		vec3 godotSpecular = totalSpecular;
		#ifdef USE_CLEARCOAT
			godotSpecular += clearcoatSpecularDirect * material.clearcoat;
		#endif
		#ifdef USE_FOG
			godotSpecular *= godotFogAt( ${FOG_VIEW_VARYING} ).a;
		#endif
		gl_FragColor = vec4( godotSpecular, ${SCREEN_SPACE_READ.scatteringStrength} * ${SCATTERING_TEXEL} );
		return;
	}`;

const THREE_OPAQUE = '#include <opaque_fragment>';

const OUTPUT: TextEdit = { three: THREE_OPAQUE, godot: `${THREE_OPAQUE}${SPECULAR_OUTPUT}` };

/** For every standard and physical program compiled after the call. Idempotent. */
export function installGodotSeparateSpecular(): boolean {
  return installChunkEdits({
    mark: SPECULAR_OUTPUT,
    patch: 'separate specular',
    fragmentShaders: { standard: [OUTPUT], physical: [OUTPUT] },
    requires: [installNormalRoughnessPrepass, installFogComposite],
  });
}
