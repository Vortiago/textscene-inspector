/**
 * The scene-level light pass before each render of a scene: it fits every declared shadow and writes
 * the area lights' uniforms, the sun shadows' soft shadow angles, every light's specular amount and
 * size, and the blocker searches every lit material compiles. Godot fits a directional shadow to
 * whichever camera renders, and gives an omni or spot light its slot in the atlas of the viewport
 * that renders it. So the pass rides `scene.onBeforeRender`: the main view, a SubViewport pass and a
 * screenshot each get their own, whatever order they render in.
 */

import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import {
  fitSceneDirectionalShadows,
  releaseSceneLights,
} from '../shaders/shadows/directional/fitSceneDirectionalShadows.js';
import { sceneLights } from '../shaders/shadows/directional/lightLists.js';
import { fitScenePositionalShadows } from '../shaders/shadows/positional/fitScenePositionalShadows.js';
import { ViewportShadowAtlas } from '../shaders/shadows/positional/viewportShadowAtlas.js';
import type { PositionalShadowAtlasSettings } from '../godot/rendering/lights/positionalShadowAtlas.js';
import { renderUnderWay } from './viewportRender/worldRender.js';
import { observeSceneCamera, observeSceneRenderEnd } from './sceneRenderCamera.js';
import { useByValue } from './hooks/useByValue.js';
import { sameData } from '../utils/sameData.js';
import { useRootViewportDescription } from './viewportRender/useRootViewportDescription.js';
import { writeAreaLightUniforms } from './areaLight/areaLightFalloff.js';
import { areAtlasesUpdatedPerFrame, updateTextureAtlases } from './textureAtlas/updateTextureAtlases.js';
import { writeLightSpecularUniforms } from './lightSpecular/lightSpecular.js';
import { writeLightBakeModeUniforms } from './lightBakeMode/lightBakeMode.js';
import { writeLightSizeUniforms } from './lightSize/lightSize.js';
import { slottedLights } from './lightSlots.js';
import { defineSoftShadowSearch, releaseSoftShadowSearch } from './shadowFilter/softShadowSearch.js';
import { searchesPositionalBlockers } from '../shaders/shadows/positional/softShadowRadius.js';
import {
  drawsDirectionalSoftShadows,
  searchesDirectionalBlockers,
  setSunSoftShadowAngles,
} from './directionalShadow/sunSoftShadow.js';
import {
  beginSunRender,
  endSunRender,
  publishSceneSuns,
  releaseSceneSuns,
} from './surfaceLight/surfaceLight.js';
import {
  publishScenePositionalLights,
  releaseScenePositionalLights,
} from './surfaceLight/positionalSurfaceLights.js';

/**
 * One render's light pass: the sun swap in the directional fit makes the writers after it walk again.
 * @perFrame
 */
function prepareSceneLights(
  scene: THREE.Scene,
  camera: THREE.Camera,
  positionalAtlas: ViewportShadowAtlas,
  tickMsec: number,
  maxTextureSize: number
): void {
  const lights = sceneLights(scene);
  fitSceneDirectionalShadows(scene, camera, lights);
  fitScenePositionalShadows(lights, camera, positionalAtlas, tickMsec);
  // The atlases hold the area and projector rects that the writers below read.
  if (!areAtlasesUpdatedPerFrame()) updateTextureAtlases(maxTextureSize);
  writeAreaLightUniforms(lights, camera);
  const shadedLights = sceneLights(scene);
  const drawsSoftShadows = drawsDirectionalSoftShadows(shadedLights, camera);
  setSunSoftShadowAngles(shadedLights, drawsSoftShadows);
  publishSceneSuns(scene, shadedLights);
  publishScenePositionalLights(scene, shadedLights);
  const slotted = slottedLights(shadedLights, camera);
  writeLightSpecularUniforms(slotted);
  writeLightBakeModeUniforms(slotted);
  writeLightSizeUniforms(slotted, drawsSoftShadows);
  defineSoftShadowSearch(scene, {
    positional: searchesPositionalBlockers(lights),
    directional: searchesDirectionalBlockers(lights),
  });
}

/** The light pass before each render of `scene`, in `atlas` outside a viewport pass. Null runs nothing. */
export function useSceneShadowFit(scene: THREE.Scene | null, atlas: PositionalShadowAtlasSettings): void {
  const getState = useThree((state) => state.get);
  const settings = useByValue(atlas, sameData);
  useEffect(() => {
    if (!scene) return undefined;
    const ownAtlas = new ViewportShadowAtlas(settings);
    const stopObserving = observeSceneCamera(scene, (camera) => {
      prepareSceneLights(
        scene,
        camera,
        renderUnderWay()?.shadowAtlas ?? ownAtlas,
        performance.now(),
        getState().gl.capabilities.maxTextureSize
      );
      beginSunRender(scene);
    });
    const stopFinishing = observeSceneRenderEnd(scene, () => endSunRender(scene));
    return () => {
      stopObserving();
      stopFinishing();
      endSunRender(scene);
      releaseSceneLights(scene);
      releaseSceneSuns(scene);
      releaseScenePositionalLights(scene);
      releaseSoftShadowSearch(scene);
      ownAtlas.dispose();
    };
  }, [scene, settings, getState]);
}

/** Mounted once per 3D canvas, for the canvas's own scene. */
export function SceneShadowFitter() {
  useSceneShadowFit(
    useThree((state) => state.scene),
    useRootViewportDescription().positionalShadowAtlas
  );
  return null;
}
