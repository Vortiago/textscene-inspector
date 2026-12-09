/**
 * What every lit program reads of the screen-space indirect lighting (`ssilSceneChunk.ts`): the
 * light of the render that draws.
 */

import * as THREE from 'three';
import { installedSlot, showInSlot } from '../sharedTexture.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';

export const SSIL_UNIFORM = { light: 'godotSsilLight' } as const;

/** `ssil_buffer`, full size, in Godot's rows. three never uploads the slot and binds whatever it holds. */
export const indirectLightSlot = installedSlot(SSIL_UNIFORM.light, THREE.Texture);

/** Shows `light` to the lit programs that draw next. */
export function showIndirectLight(renderer: THREE.WebGLRenderer, light: THREE.Texture): void {
  showInSlot(renderer, indirectLightSlot, light);
  screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight] = 1;
}

/** Shows no indirect light to the lit programs that draw next. */
export function hideIndirectLight(): void {
  screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight] = 0;
}
