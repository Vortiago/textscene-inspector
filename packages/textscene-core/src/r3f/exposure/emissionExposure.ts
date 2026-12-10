/**
 * Godot scales a shaded surface's emission by the exposure factor of the render
 * (`scene_forward_clustered.glsl:1679-1683`; an unshaded surface keeps its emission whole). The
 * lit programs read the factor from one shared buffer, which `sceneExposure.ts` writes before each
 * render of a scene.
 */

import { installedOr } from '../../shaders/uniforms/litUniform.js';

const EXPOSURE_UNIFORM = 'godotEmissionExposure';

/**
 * The factor the next render scales its emission by. A one-element array, not a number:
 * `UniformsUtils.cloneUniforms` copies a number for each material and keeps a typed array by
 * reference (three r187 `UniformsUtils.js:43-64`), so every material reads this buffer. After a dev
 * server reloads this module, it is the buffer the earlier evaluation installed.
 */
export const EMISSION_EXPOSURE = installedOr(EXPOSURE_UNIFORM, Float32Array, () => Float32Array.of(1));
