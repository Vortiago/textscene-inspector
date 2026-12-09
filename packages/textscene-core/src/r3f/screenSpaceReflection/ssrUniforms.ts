/**
 * The reflection every lit program reads of the screen-space reflection (`ssrSceneChunk.ts`): the
 * reflection of the render that draws.
 */

import * as THREE from 'three';
import { leaveSlot, showInSlot } from '../sharedTexture.js';
import { installedSlot } from '../../shaders/uniforms/sharedTexture.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';

export const SSR_UNIFORM = { reflection: 'godotSsrReflection', mipLevel: 'godotSsrMipLevel' } as const;

/** `ssr_buffer` and `ssr_mip_level_buffer`: three never uploads a slot and binds whatever it holds. */
export const reflectionSlot = installedSlot(SSR_UNIFORM.reflection, THREE.Texture);
export const mipLevelSlot = installedSlot(SSR_UNIFORM.mipLevel, THREE.Texture);

/** A trace the colour pass reads, resolved by it where `resolves` (`scene_forward_clustered.glsl:2179`). */
export interface ShownReflection {
  readonly reflection: THREE.Texture;
  readonly mipLevel: THREE.Texture;
  readonly resolves: boolean;
}

/** The value of `showsReflection` that marks a reflection the colour pass resolves. */
export const SHOWS_RESOLVED_REFLECTION = 2;

/** Shows `shown` to the lit programs that draw next. */
export function showReflection(renderer: THREE.WebGLRenderer, shown: ShownReflection): void {
  showInSlot(renderer, reflectionSlot, shown.reflection);
  showInSlot(renderer, mipLevelSlot, shown.mipLevel);
  screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = shown.resolves ? SHOWS_RESOLVED_REFLECTION : 1;
}

/** Takes `shown`'s textures off the slots before they go, as binding a deleted texture is an error. */
export function leaveReflection(renderer: THREE.WebGLRenderer, shown: ShownReflection): void {
  leaveSlot(renderer, reflectionSlot, shown.reflection);
  leaveSlot(renderer, mipLevelSlot, shown.mipLevel);
}

/** Shows no reflection to the lit programs that draw next. */
export function hideReflection(): void {
  screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = 0;
}
