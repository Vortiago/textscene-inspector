/**
 * What every lit program reads of the reflection probes (`probeShaderChunk.ts`): the reflection
 * atlas, and their count and the atlas's layout. The probes' rows are in the scene rows
 * (`sceneRows.ts`). Each scene with probes shows its own before each of its renders, and none
 * after, so a scene without probes reads none.
 */

import * as THREE from 'three';
import { installedSlot } from '../../shaders/uniforms/sharedTexture.js';
import { installedOr } from '../../shaders/uniforms/litUniform.js';

export const REFLECTION_PROBE_UNIFORMS = {
  atlas: 'godotReflectionAtlas',
  probes: 'godotReflectionProbes',
} as const;

/**
 * The texture a lit material samples the atlas through. three never uploads it, as its version
 * stays 0 (three r187 `WebGLTextures.js:653`), and binds whatever handle it holds: the shown
 * scene's, or three's empty texture.
 */
export const atlasSlot = installedSlot(REFLECTION_PROBE_UNIFORMS.atlas, THREE.DataArrayTexture);

/** Arrays, not scalars: three caches a scalar uniform by value (r187 `WebGLUniforms.js:165-175`). */
export const shownProbes = installedOr(
  REFLECTION_PROBE_UNIFORMS.probes,
  Float32Array,
  () => new Float32Array(4)
);
