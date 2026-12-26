/**
 * Fits every declared light in Godot's list of shadowed directional lights to the camera about to
 * render the scene, in its share of Godot's directional shadow atlas.
 * three r187 updates the world matrices before it calls `scene.onBeforeRender`, where this runs
 * (`WebGLRenderer.js:1667-1682`).
 */

import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { type DirectionalShadowAtlasRect } from '../../../godot/rendering/lights/directionalShadow.js';
import type { DirectionalShadowDeclaration } from './declaration.js';
import { directionalShadowAtlasSide } from './shadowAtlas.js';
import { dropLight, isDropped, restoreDroppedLight } from './droppedLight.js';
import { isViewingCamera, type DirectionalShadowBox, type ViewingCamera } from './fitDirectionalShadowBox.js';
import { fitDirectionalShadowSplits, DirectionalShadowSplits } from './fitDirectionalShadowSplits.js';
import {
  declaredDirectionalLights,
  directionalLightLists,
  sceneLights,
  type DeclaredDirectionalLight,
  type DirectionalLightLists,
  type SceneLight,
} from './lightLists.js';
import {
  attachSplitSun,
  followDeclaredLight,
  releaseSplitSun,
  splitSunOf,
  type SplitSunLight,
} from './splitSun.js';
import { NO_SHADOW_FADE } from './splitShadow.js';
import { ShadowView } from '../casterPlanes.js';
import { updateShadowProjection } from '../shadowProjection.js';
import { DEFAULT_TIGHTER_SHADOW_CASTER_CULLING } from '../../../godot/rendering/lights/shadowCasterCull.js';

/**
 * The split suns each scene's last fit placed. Written only by `fitSceneDirectionalShadows`, on
 * every render of the scene, so it holds the suns of the render in progress.
 */
// eslint-disable-next-line no-restricted-syntax -- each render replaces the scene's suns, so it holds state, not a build cache
const fittedSuns = new WeakMap<THREE.Object3D, readonly SplitSunLight[]>();
const NO_SUNS: readonly SplitSunLight[] = [];

/**
 * Whether a directional shadow split of this render of `scene` holds `box`: Godot culls a
 * geometry instance for each directional split as well as for the camera
 * (`renderer_scene_cull.cpp:3140`).
 * @perFrame
 */
export function sceneSplitsHold(scene: THREE.Object3D, box: THREE.Box3): boolean {
  const suns = fittedSuns.get(scene) ?? NO_SUNS;
  for (let index = 0; index < suns.length; index++) {
    if (suns[index]!.shadow.holdsBox(box)) return true;
  }
  return false;
}

/**
 * A camera without a depth range (a bare `THREE.Camera`) fits nothing. A light without a declaration
 * keeps its shadow camera untouched and casts unfaded. A declared light casts only from Godot's list
 * of shadowed lights, and a light past Godot's eighth leaves the render. `lights` is
 * `sceneLights(scene)`.
 * @perFrame
 */
export function fitSceneDirectionalShadows(
  scene: THREE.Object3D,
  camera: THREE.Camera,
  lights: readonly SceneLight[],
  tighterCasterCulling = DEFAULT_TIGHTER_SHADOW_CASTER_CULLING
): void {
  const lastSuns = fittedSuns.get(scene);
  fittedSuns.set(scene, NO_SUNS);
  if (!isViewingCamera(camera)) return;
  const declared = declaredDirectionalLights(lights);
  const lists = directionalLightLists(declared, directionalShadowAtlasSide());
  if (declared.length === 0) return;
  const view = tighterCasterCulling && lists.shares.size ? scratchView.set(camera) : null;
  for (let index = 0; index < declared.length; index++)
    fitDeclaredLight(declared[index]!, lists, camera, view);
  fittedSuns.set(scene, sunsOf(declared, lastSuns));
}

/** @perFrame */
function sunsOf(
  declared: readonly DeclaredDirectionalLight[],
  last: readonly SplitSunLight[] | undefined
): SplitSunLight[] {
  // The scene's own array from the last fit, emptied: no array a render.
  const suns = last && last !== NO_SUNS ? (last as SplitSunLight[]) : [];
  truncate(suns, 0);
  for (let index = 0; index < declared.length; index++) {
    const { light } = declared[index]!;
    const sun = isDropped(light) ? null : splitSunOf(light);
    if (sun) suns.push(sun);
  }
  return suns;
}

/** Hands every declared light back its own shading and layers, for a fitter that stops fitting. */
export function releaseSceneLights(scene: THREE.Object3D): void {
  for (const { light } of declaredDirectionalLights(sceneLights(scene))) {
    releaseSplitSun(light);
    restoreDroppedLight(light);
  }
}

/**
 * A visible light past Godot's eighth leaves the render. A light in Godot's list of shadowed lights
 * casts in its share of the atlas through its split sun, in one, two or four splits. Any other
 * declared light gets no fit and no split sun, and its declaration leaves its `castShadow` off.
 * @perFrame
 */
function fitDeclaredLight(
  { light, declaration, isVisible }: DeclaredDirectionalLight,
  lists: DirectionalLightLists,
  camera: ViewingCamera,
  view: ShadowView | null
): void {
  if (isVisible && !lists.drawn.has(light)) {
    dropLight(light);
    return;
  }
  restoreDroppedLight(light);
  const lightRect = lists.shares.get(light);
  if (!lightRect || !light.castShadow) {
    releaseSplitSun(light);
    return;
  }
  fitSplitLight(light, declaration, lightRect, camera, view);
  const sun = splitSunOf(light);
  if (sun) sun.shadow.isDrawnFirst = lists.first === light;
}

const fitOf = perObject((_light: THREE.DirectionalLight) =>
  perObject((_camera: ViewingCamera) => ({ splits: null as DirectionalShadowSplits | null }))
);

const scratchView = new ShadowView();

/** @notPerFrame one fit per sun and viewing camera */
function newFit(camera: ViewingCamera, declaration: DirectionalShadowDeclaration): DirectionalShadowSplits {
  return new DirectionalShadowSplits({
    camera,
    declaration,
    lightPosition: new THREE.Vector3(),
    targetPosition: new THREE.Vector3(),
    up: new THREE.Vector3(),
    shadowMapSize: 0,
  });
}

/** @perFrame */
function fitSplitLight(
  light: THREE.DirectionalLight,
  declaration: DirectionalShadowDeclaration,
  lightRect: DirectionalShadowAtlasRect,
  camera: ViewingCamera,
  view: ShadowView | null
): void {
  const splits = (fitOf(light)(camera).splits ??= newFit(camera, declaration));
  const { input } = splits;
  light.getWorldPosition(input.lightPosition);
  light.target.getWorldPosition(input.targetPosition);
  input.up.setFromMatrixColumn(light.matrixWorld, 1).normalize();
  input.declaration = declaration;
  // No camera, bias or caster plane changes until every split is finite.
  if (!fitDirectionalShadowSplits(splits, lightRect)) {
    const sun = splitSunOf(light);
    if (sun) sun.shadow.fade = NO_SHADOW_FADE;
    return;
  }
  const sun = attachSplitSun(light);
  followDeclaredLight(sun, light, input.lightPosition, input.targetPosition);
  const { shadow } = sun;
  shadow.setSplits(declaration.splitCount, lightRect);
  shadow.flattensNearCasters = declaration.flattensNearCasters;
  shadow.casterBias = declaration.casterBias;
  shadow.casterCull.set(view, splits.fitter.axes);
  for (let slot = 0; slot < splits.ends.length; slot++) {
    const box = splits.box(slot);
    if (slot < shadow.splitCount) {
      const splitCamera = shadow.getCamera(slot);
      splitCamera.position.copy(input.lightPosition);
      splitCamera.up.copy(input.up);
      splitCamera.lookAt(input.targetPosition);
      applyShadowCameraBox(splitCamera, box);
      splitCamera.updateMatrixWorld();
    }
    shadow._cascadeData[slot]!.set(splits.ends[slot]!, 0, box.normalBias, 0);
    shadow.depthBiases.setComponent(slot, box.depthBias);
    shadow.godotRangeBegins.setComponent(slot, box.rangeBegin);
    shadow.zRanges.setComponent(slot, box.zRange);
  }
  shadow.fade = splits.fade;
  shadow.placeSplitFrusta(splits.planes);
}

/** @perFrame */
function applyShadowCameraBox(shadowCamera: THREE.OrthographicCamera, box: DirectionalShadowBox): void {
  shadowCamera.left = box.left;
  shadowCamera.right = box.right;
  shadowCamera.top = box.top;
  shadowCamera.bottom = box.bottom;
  shadowCamera.near = box.near;
  shadowCamera.far = box.far;
  updateShadowProjection(shadowCamera);
}
