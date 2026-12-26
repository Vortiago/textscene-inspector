import type * as THREE from 'three';
import {
  directionalLightsDrawn,
  directionalShadowLightRect,
  type DirectionalShadowAtlasRect,
} from '../../../godot/rendering/lights/directionalShadow.js';
import { readDirectionalShadowDeclaration, type DirectionalShadowDeclaration } from './declaration.js';
import { isLight } from '../isLight.js';
import { truncate } from '@textscene/utils/truncate';
import { perObject } from '@textscene/utils/perObject';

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

const lightsOf = perObject((_scene: THREE.Object3D): SceneLight[] => []);
const directionalOf = perObject((_lights: readonly SceneLight[]): DeclaredDirectionalLight[] => []);

/**
 * Every light in the scene in the pre-order of three's `projectObject` (r187 `WebGLRenderer.js:1873-1897`).
 * @perFrame
 */
export function sceneLights(scene: THREE.Object3D): SceneLight[] {
  const lights = lightsOf(scene);
  truncate(lights, collectLights(scene, true, lights, 0));
  return lights;
}

/** @perFrame */
function collectLights(
  object: THREE.Object3D,
  isParentVisible: boolean,
  lights: SceneLight[],
  count: number
): number {
  const isVisible = isParentVisible && object.visible;
  if (isLight(object)) {
    const entry = lights[count];
    if (entry) {
      entry.light = object;
      entry.isVisible = isVisible;
    } else lights[count] = { light: object, isVisible };
    count++;
  }
  for (let index = 0; index < object.children.length; index++) {
    count = collectLights(object.children[index]!, isVisible, lights, count);
  }
  return count;
}

/**
 * The lights of one kind among `lights` that made a declaration, hidden ones included.
 * @perFrame
 */
export function declaredLights<Light extends THREE.Light, Declaration>(
  lights: readonly SceneLight[],
  isKind: (light: THREE.Light) => light is Light,
  read: (light: Light) => Declaration | null,
  declared: DeclaredLight<Light, Declaration>[]
): DeclaredLight<Light, Declaration>[] {
  let count = 0;
  for (let index = 0; index < lights.length; index++) {
    const { light, isVisible } = lights[index]!;
    if (!isKind(light)) continue;
    const declaration = read(light);
    if (!declaration) continue;
    const entry = declared[count];
    if (entry) {
      entry.light = light;
      entry.declaration = declaration;
      entry.isVisible = isVisible;
    } else declared[count] = { light, declaration, isVisible };
    count++;
  }
  truncate(declared, count);
  return declared;
}

/**
 * The declared directional lights among `lights`, hidden ones included.
 * @perFrame
 */
export function declaredDirectionalLights(lights: readonly SceneLight[]): DeclaredDirectionalLight[] {
  return declaredLights(lights, isDirectionalLight, readDirectionalShadowDeclaration, directionalOf(lights));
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

const listsOf = perObject((_declared: readonly DeclaredDirectionalLight[]) => ({
  visible: [] as DeclaredDirectionalLight[],
  selected: [] as DeclaredDirectionalLight[],
  order: [] as THREE.DirectionalLight[],
  drawn: new Set<THREE.DirectionalLight>(),
  first: null as THREE.DirectionalLight | null,
  shares: new Map<THREE.DirectionalLight, DirectionalShadowAtlasRect>(),
  rects: [] as DirectionalShadowAtlasRect[],
  side: 0,
}));

/** @perFrame */
export function directionalLightLists(
  declared: readonly DeclaredDirectionalLight[],
  atlasSide: number
): DirectionalLightLists {
  const lists = listsOf(declared);
  let count = 0;
  for (let index = 0; index < declared.length; index++) {
    if (declared[index]!.isVisible) lists.visible[count++] = declared[index]!;
  }
  truncate(lists.visible, count);
  const drawn = directionalLightsDrawn(lists.visible, lists.selected);
  let changed = lists.order.length !== drawn.length || lists.side !== atlasSide;
  let shadowed = 0;
  for (let index = 0; index < drawn.length; index++) {
    const { light, declaration } = drawn[index]!;
    if (declaration.sharesAtlas) shadowed++;
    if (lists.order[index] !== light || lists.shares.has(light) !== declaration.sharesAtlas) changed = true;
  }
  // Clearing a Set or Map frees its backing store.
  if (!changed) return lists;
  lists.side = atlasSide;
  lists.first = drawn[0]?.light ?? null;
  lists.drawn.clear();
  lists.shares.clear();
  let slot = 0;
  for (let index = 0; index < drawn.length; index++) {
    const { light, declaration } = drawn[index]!;
    lists.drawn.add(light);
    lists.order[index] = light;
    if (!declaration.sharesAtlas) continue;
    const rect = (lists.rects[slot] ??= { x: 0, y: 0, width: 0, height: 0 });
    lists.shares.set(light, directionalShadowLightRect(atlasSide, shadowed, slot, rect));
    slot++;
  }
  truncate(lists.order, drawn.length);
  return lists;
}
