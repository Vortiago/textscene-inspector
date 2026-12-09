/**
 * What every lit program reads of the screen-space effects: the state of the passes, and the
 * best-fit normal table the normal-roughness prepass encodes with. Each render that runs an effect
 * shows its own result, and none after.
 */

import * as THREE from 'three';
import { installedSlot } from '../sharedTexture.js';
import { installedOr } from '../shaderPatch/litUniform.js';

export const SCREEN_SPACE_UNIFORM = {
  bestFitNormals: 'godotBestFitNormals',
  state: 'godotScreenSpaceState',
} as const;

/** Godot's best-fit normal length table (`best_fit_normal.glsl`), read at the nearest texel. */
export const bestFitNormalsSlot = installedSlot(SCREEN_SPACE_UNIFORM.bestFitNormals, THREE.Texture);

/** The `vec4`s of {@link screenSpaceState}, which the GLSL declares as an array. */
export const SCREEN_SPACE_STATE_VECTORS = 2;

/**
 * Written only by `SceneScreenSpaceEffects` and the prepass. A typed array, which `cloneUniforms`
 * keeps by reference, so every material reads this buffer.
 */
export const screenSpaceState = installedOr(
  SCREEN_SPACE_UNIFORM.state,
  Float32Array,
  () => new Float32Array(SCREEN_SPACE_STATE_VECTORS * 4)
);

/**
 * The indices of the components of {@link screenSpaceState}: 1 while the normal-roughness prepass
 * draws, 1 while a render shows its reflection, the alpha below which the
 * prepass cuts a surface, 1 while a render shows its ambient occlusion, and 1 while it shows its
 * indirect light.
 */
export const SCREEN_SPACE_STATE = {
  drawsNormalRoughness: 0,
  showsReflection: 1,
  prepassCut: 2,
  showsOcclusion: 3,
  showsIndirectLight: 4,
} as const;

/** The GLSL read of each component of the vector uniform `uniform`, by the component's index. */
export function componentReads<Name extends string>(
  uniform: string,
  indices: Readonly<Record<Name, number>>
): Record<Name, string> {
  const entries = Object.entries<number>(indices).map(([name, index]) => [
    name,
    `${uniform}.${'xyzw'[index]}`,
  ]);
  return Object.fromEntries(entries) as Record<Name, string>;
}

/** The GLSL read of each component of {@link screenSpaceState}, four to each `vec4` of the array. */
export const SCREEN_SPACE_READ = Object.fromEntries(
  Object.entries<number>(SCREEN_SPACE_STATE).map(([name, index]) => [
    name,
    `${SCREEN_SPACE_UNIFORM.state}[ ${index >> 2} ].${'xyzw'[index & 3]}`,
  ])
) as Record<keyof typeof SCREEN_SPACE_STATE, string>;
