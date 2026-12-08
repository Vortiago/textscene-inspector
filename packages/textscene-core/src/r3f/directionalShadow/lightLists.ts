/**
 * The lights of a scene as the fitter sees them, and Godot's two lists of its directional lights:
 * the lights the renderer draws, and the shadowed lights that share the directional shadow atlas
 * (`renderer_scene_cull.cpp:3249-3282`).
 */

import type * as THREE from 'three';
import {
  DIRECTIONAL_SHADOW_SIZE_DEFAULT,
  directionalLightsDrawn,
  directionalShadowLightRect,
  type DirectionalShadowAtlasRect,
} from '../../godot/rendering/lights/directionalShadow.js';
import { readDirectionalShadowDeclaration, type DirectionalShadowDeclaration } from './declaration.js';
import { isLight } from '../isLight.js';
import { truncate } from '@textscene/utils/truncate';

/** A light in the scene, and whether three's render reaches it: it and every ancestor are visible. */
export interface SceneLight {
  light: THREE.Light;
  isVisible: boolean;
}

/** A light of one kind that made one kind of declaration. */
export interface DeclaredLight<Light extends THREE.Light, Declaration> extends SceneLight {
  light: Light;
  declaration: Declaration;
}

/** A directional light that declared its shadow. */
export type DeclaredDirectionalLight = DeclaredLight<THREE.DirectionalLight, DirectionalShadowDeclaration>;

/**
 * Every light in the scene, in the pre-order three's `projectObject` visits them (r187
 * `WebGLRenderer.js:1873-1897`), each marked by whether the render reaches it.
 * @perFrame
 */
export function sceneLights(scene: THREE.Object3D): SceneLight[] {
  const lights: SceneLight[] = [];
  collectLights(scene, true, lights);
  return lights;
}

/** @perFrame */
function collectLights(object: THREE.Object3D, isParentVisible: boolean, lights: SceneLight[]): void {
  const isVisible = isParentVisible && object.visible;
  if (isLight(object)) lights.push({ light: object, isVisible });
  for (let index = 0; index < object.children.length; index++) {
    collectLights(object.children[index]!, isVisible, lights);
  }
}

/**
 * The lights of one kind among `lights` that made a declaration, hidden ones included.
 * @perFrame
 */
export function declaredLights<Light extends THREE.Light, Declaration>(
  lights: readonly SceneLight[],
  isKind: (light: THREE.Light) => light is Light,
  read: (light: Light) => Declaration | null
): DeclaredLight<Light, Declaration>[] {
  const declared: DeclaredLight<Light, Declaration>[] = [];
  for (let index = 0; index < lights.length; index++) {
    const { light, isVisible } = lights[index]!;
    if (!isKind(light)) continue;
    const declaration = read(light);
    if (declaration) declared.push({ light, declaration, isVisible });
  }
  return declared;
}

/**
 * The declared directional lights among `lights`, hidden ones included.
 * @perFrame
 */
export function declaredDirectionalLights(lights: readonly SceneLight[]): DeclaredDirectionalLight[] {
  return declaredLights(lights, isDirectionalLight, readDirectionalShadowDeclaration);
}

/**
 * A split sun is no `DirectionalLight`, so a walk of the lights meets each sun once.
 * @perFrame
 */
export function isDirectionalLight(light: THREE.Object3D): light is THREE.DirectionalLight {
  return (light as THREE.DirectionalLight).isDirectionalLight === true;
}

/** Godot's lists for a scene: the lights it draws, and each shadowed light's share of the atlas. */
export interface DirectionalLightLists {
  drawn: ReadonlySet<THREE.DirectionalLight>;
  /** The first drawn light, null for a scene that draws none. */
  first: THREE.DirectionalLight | null;
  shares: ReadonlyMap<THREE.DirectionalLight, DirectionalShadowAtlasRect>;
}

/** The lists `directionalLightLists` returns, and the scratch it builds them from. Each call rewrites them. */
const visibleLights: DeclaredDirectionalLight[] = [];
const shadowedLights: DeclaredDirectionalLight[] = [];
const sharedLists = {
  drawn: new Set<THREE.DirectionalLight>(),
  first: null as THREE.DirectionalLight | null,
  shares: new Map<THREE.DirectionalLight, DirectionalShadowAtlasRect>(),
};

/**
 * Godot's lists, from the visible declared lights in pre-order, valid until the next call. Godot also
 * skips a light on a layer the camera does not see (`renderer_scene_cull.cpp:3258`). The previewer
 * maps neither `cull_mask` nor `layers` to three, so the lists ignore layers. Lists per camera would
 * cost two cameras that differ a sun attached and released, and every program switched on each render.
 * @perFrame
 */
export function directionalLightLists(declared: readonly DeclaredDirectionalLight[]): DirectionalLightLists {
  let visibleCount = 0;
  for (let index = 0; index < declared.length; index++) {
    if (declared[index]!.isVisible) visibleLights[visibleCount++] = declared[index]!;
  }
  truncate(visibleLights, visibleCount);
  const drawn = directionalLightsDrawn(visibleLights);
  // `renderer_scene_cull.cpp:3257-3277`: the drawn lights that share the atlas take their shares
  // in drawn order.
  let shadowedCount = 0;
  sharedLists.drawn.clear();
  for (let index = 0; index < drawn.length; index++) {
    sharedLists.drawn.add(drawn[index]!.light);
    if (drawn[index]!.declaration.sharesAtlas) shadowedLights[shadowedCount++] = drawn[index]!;
  }
  truncate(shadowedLights, shadowedCount);
  sharedLists.shares.clear();
  for (let index = 0; index < shadowedCount; index++) {
    sharedLists.shares.set(
      shadowedLights[index]!.light,
      directionalShadowLightRect(DIRECTIONAL_SHADOW_SIZE_DEFAULT, shadowedCount, index)
    );
  }
  sharedLists.first = drawn[0]?.light ?? null;
  return sharedLists;
}
