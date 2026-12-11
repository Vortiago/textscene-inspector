/**
 * What every lit program reads of the reflection probes (`probeShaderChunk.ts`): the reflection
 * atlas, and their count and the atlas's layout. The probes' rows are in the scene rows
 * (`sceneRows.ts`). Each scene with probes shows its own before each of its renders, and none
 * after, so a scene without probes reads none.
 */

import * as THREE from 'three';
import { sharedSlot } from '../../shaders/uniforms/sharedTexture.js';

/**
 * The texture a lit material samples the atlas through. three never uploads it, as its version
 * stays 0 (three r187 `WebGLTextures.js:653`), and binds whatever handle it holds: the shown
 * scene's, or three's empty texture.
 */
export const atlasSlot = sharedSlot(THREE.DataArrayTexture);

/** Arrays, not scalars: three caches a scalar uniform by value (r187 `WebGLUniforms.js:165-175`). */
export const shownProbes = new Float32Array(4);
