/**
 * What every lit program reads of the screen-space effects: the state of the passes, and the
 * best-fit normal table the normal-roughness prepass encodes with. Each render that runs an effect
 * shows its own result, and none after.
 */

import * as THREE from 'three';
import { installedSlot } from '../../shaders/uniforms/sharedTexture.js';
import { installedOr } from '../../shaders/uniforms/litUniform.js';

const SCREEN_SPACE_UNIFORM = {
  bestFitNormals: 'godotBestFitNormals',
  state: 'godotScreenSpaceState',
} as const;

/** Godot's best-fit normal length table (`best_fit_normal.glsl`), read at the nearest texel. */
export const bestFitNormalsSlot = installedSlot(SCREEN_SPACE_UNIFORM.bestFitNormals, THREE.Texture);

/** The `vec4`s of {@link screenSpaceState}, which the GLSL declares as an array. */
const SCREEN_SPACE_STATE_VECTORS = 2;

/**
 * Written only by `SceneScreenSpaceEffects` and the prepass. A typed array, which `cloneUniforms`
 * keeps by reference, so every material reads this buffer.
 */
export const screenSpaceState = installedOr(
  SCREEN_SPACE_UNIFORM.state,
  Float32Array,
  () => new Float32Array(SCREEN_SPACE_STATE_VECTORS * 4)
);

/** Each flag is 1 while on. `prepassCut` and `scatteringStrength` hold the drawn surface's values. */
export const SCREEN_SPACE_STATE = {
  drawsNormalRoughness: 0,
  showsReflection: 1,
  prepassCut: 2,
  showsOcclusion: 3,
  showsIndirectLight: 4,
  drawsSpecular: 5,
  scatteringStrength: 6,
} as const;
