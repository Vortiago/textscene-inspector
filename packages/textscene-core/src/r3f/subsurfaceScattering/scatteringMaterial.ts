import type * as THREE from 'three';
import { signedScatteringStrength } from '../../godot/rendering/environment/subsurfaceScattering';
import type { IUniform } from 'three';
import type { ProgramInjection } from '../materialProgramInputs';
import type { SubsurfaceScattering } from '../../resources/materials/standardmaterial3d/types';
import { editedProgram } from '../shaderPatch/chunkPatch';
import { recordedOn } from '../materials/recordedOnMaterial';
import { pendingMapStandIn } from '../materials/pendingMapStandIn';
import { SCATTERING_TEXEL } from './separateSpecular.js';
import type { PrepassDraw } from '../../shaders/pipeline/depthPrepass.js';
import {
  drawOverFrameDepth,
  separateSpecularDrawOf,
  setSeparateSpecularDraw,
} from '../../shaders/pipeline/separateSpecularDraws.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';

const STRENGTH_KEY = 'godotScatteringStrength';

export function scatteringUserData({ strength, isSkin }: SubsurfaceScattering): Record<string, unknown> {
  return { [STRENGTH_KEY]: signedScatteringStrength(strength, isSkin) };
}

/**
 * The signed strength `material` records, null for a material that scatters nothing.
 * @perFrame
 */
export const scatteringStrengthOf = (material: THREE.Material): number | null =>
  recordedOn<number | null>(material, STRENGTH_KEY, null);

/** Its own program, turned to the specular output by the state flag. A non-scattering material draws none. */
function ownProgramSpecularDraw(material: THREE.Material): PrepassDraw {
  return {
    material,
    around: (draw) => {
      const strength = scatteringStrengthOf(material);
      if (strength === null) return;
      screenSpaceState[SCREEN_SPACE_STATE.scatteringStrength] = strength;
      drawOverFrameDepth(material, draw);
    },
  };
}

/** Written only by `bindScatteringTexture`. Not `userData`, which a material's clone copies through JSON. */
// eslint-disable-next-line no-restricted-syntax -- bindScatteringTexture writes or deletes an entry from outside
const scatteringTextures = new WeakMap<THREE.Material, THREE.Texture>();

/** Gives `material` its `subsurf_scatter_texture`, or none. A rebind needs no recompile. */
export function bindScatteringTexture(material: THREE.Material, texture: THREE.Texture | null): void {
  if (texture) scatteringTextures.set(material, texture);
  else scatteringTextures.delete(material);
}

/** The sampler is `hint_default_white` (`material.cpp:1147`), so no texture leaves the strength whole. */
function scatteringTextureOf(material: THREE.Material): THREE.Texture {
  return scatteringTextures.get(material) ?? pendingMapStandIn('subsurf_scatter_texture');
}

function scatteringUniforms(material: THREE.Material): Record<string, IUniform> {
  return {
    godotScatteringTexture: {
      get value() {
        return scatteringTextureOf(material);
      },
    },
    // The texture's own transform carries the slot's UV1 transform, as three's `mapTransform` does.
    godotScatteringTransform: {
      get value() {
        const texture = scatteringTextureOf(material);
        if (texture.matrixAutoUpdate) texture.updateMatrix();
        return texture.matrix;
      },
    },
  };
}

const UV_PARS = `#include <uv_pars_vertex>
uniform mat3 godotScatteringTransform;
varying vec2 vGodotScatteringUv;`;

const UV = `#include <uv_vertex>
vGodotScatteringUv = ( godotScatteringTransform * vec3( uv, 1.0 ) ).xy;`;

/** UV1's `triplanar_texture` under triplanar mapping (`material.cpp:1966-1970`), else `base_uv`'s texel. */
const TEXEL = /* glsl */ `
uniform sampler2D godotScatteringTexture;
uniform mat3 godotScatteringTransform;
varying vec2 vGodotScatteringUv;
#if defined( GODOT_UV1_TRIPLANAR )
	#define ${SCATTERING_TEXEL} ( texture2D( godotScatteringTexture, godotTriplanarUv( godotScatteringTransform, vGodotUv1TriplanarPos.xy ) ).r * vGodotUv1PowerNormal.z + texture2D( godotScatteringTexture, godotTriplanarUv( godotScatteringTransform, vGodotUv1TriplanarPos.xz ) ).r * vGodotUv1PowerNormal.y + texture2D( godotScatteringTexture, godotTriplanarUv( godotScatteringTransform, vGodotUv1TriplanarPos.zy * vec2( - 1.0, 1.0 ) ) ).r * vGodotUv1PowerNormal.x )
#else
	#define ${SCATTERING_TEXEL} texture2D( godotScatteringTexture, vGodotScatteringUv ).r
#endif
#include <clipping_planes_pars_fragment>`;

/** What a material that scatters compiles with: its texture's read, and its entry among the live ones. */
export const GODOT_SUBSURFACE_SCATTERING: ProgramInjection = {
  cacheKey: 'godot-subsurface-scattering',
  onBeforeCompile(shader) {
    Object.assign(shader.uniforms, scatteringUniforms(this));
    editedProgram(
      shader,
      {
        vertex: [
          { three: '#include <uv_pars_vertex>', godot: UV_PARS },
          { three: '#include <uv_vertex>', godot: UV },
        ],
        fragment: [{ three: '#include <clipping_planes_pars_fragment>', godot: TEXEL }],
      },
      'subsurface scattering'
    );
    if (!separateSpecularDrawOf(this)) setSeparateSpecularDraw(this, ownProgramSpecularDraw(this));
  },
};
