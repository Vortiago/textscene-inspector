/**
 * Godot's directional soft shadows: whether a render compiles and draws the blocker search, and each
 * sun shadow's angle for it. Godot turns the search on for every directional light of a render once
 * one light needs it (`light_storage.cpp:680-686`, `scene_forward_clustered.glsl:2310`). The scene's
 * light pass (`SceneShadowFitter.tsx`) sets the angles before each render.
 */

import type * as THREE from 'three';
import type { SceneLight } from '../../shaders/shadows/directional/lightLists.js';
import {
  readDirectionalShadowDeclaration,
  type DirectionalShadowDeclaration,
} from '../../shaders/shadows/directional/declaration.js';
import { declaredLightOf, isSplitSun } from '../../shaders/shadows/directional/splitSun.js';

/**
 * The declaration of the light a slotted directional light or sun shades for.
 * @perFrame
 */
function declarationOf(light: THREE.Light): DirectionalShadowDeclaration | null {
  const declared = declaredLightOf(light);
  return declared ? readDirectionalShadowDeclaration(declared) : null;
}

/** @perFrame */
function drawsSoftShadow(light: THREE.Light): boolean {
  return declarationOf(light)?.drawsSoftShadow === true;
}

/**
 * Whether any directional light drawn through `camera` turns Godot's directional soft shadows on.
 * @perFrame
 */
export function drawsDirectionalSoftShadows(lights: readonly SceneLight[], camera: THREE.Camera): boolean {
  for (let index = 0; index < lights.length; index++) {
    const { light, isVisible } = lights[index]!;
    if (!isVisible || !light.layers.test(camera.layers)) continue;
    const isDirectional = (light as THREE.DirectionalLight).isDirectionalLight || isSplitSun(light);
    if (isDirectional && drawsSoftShadow(light)) return true;
  }
  return false;
}

/**
 * Sets the soft shadow angle of each split sun among `lights`, and 0 on all of them while
 * `drawsSoftShadows` is off.
 * @perFrame
 */
export function setSunSoftShadowAngles(lights: readonly SceneLight[], drawsSoftShadows: boolean): void {
  for (let index = 0; index < lights.length; index++) {
    const { light } = lights[index]!;
    if (!isSplitSun(light)) continue;
    light.shadow.softShadowAngle = drawsSoftShadows ? (declarationOf(light)?.softShadowAngle ?? 0) : 0;
  }
}
