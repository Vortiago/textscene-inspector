/**
 * The scene-level light pass before each render of a scene: it fits every declared shadow and writes
 * the area lights' uniforms, the sun shadows' soft shadow angles, every light's specular amount and
 * size, and the blocker searches every lit material compiles. Godot fits a directional shadow to
 * whichever camera renders, and gives an omni or spot light its slot in the atlas of the viewport
 * that renders it. So the pass rides `scene.onBeforeRender`: the main view, a SubViewport pass and a
 * screenshot each get their own, whatever order they render in.
 */

import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { useViewQuality } from './viewShow/ViewShowContext.js';
import {
  fitSceneDirectionalShadows,
  releaseSceneLights,
} from '../shaders/shadows/directional/fitSceneDirectionalShadows.js';
import { fitGodotShadows } from '../shaders/shadows/fitGodotShadows.js';
import { sceneLights } from '../shaders/shadows/directional/lightLists.js';
import { ViewportShadowAtlas } from '../shaders/shadows/positional/viewportShadowAtlas.js';
import type { PositionalShadowAtlasSettings } from '../godot/rendering/lights/positionalShadowAtlas.js';
import { renderUnderWay } from './viewportRender/worldRender.js';
import { observeSceneCamera, observeSceneRenderEnd } from './sceneRenderCamera.js';
import { useByValue } from './hooks/useByValue.js';
import { sameData } from '../utils/sameData.js';
import { useRootViewportDescription } from './viewportRender/useRootViewportDescription.js';
import { useProjectSettings } from './contexts/ProjectSettingsContext.js';
import { projectTighterShadowCasterCulling } from '../parser/projectSettingsParser.js';
import { areAtlasesUpdatedPerFrame, updateTextureAtlases } from './textureAtlas/updateTextureAtlases.js';
import { sizeDirectionalShadowAtlas } from '../shaders/shadows/directional/shadowAtlas.js';
import { nextPowerOfTwo } from '../godot/math/powerOfTwo.js';
import { useIsEditorHint } from './contexts/EditorHintContext.js';
import { drawsDirectionalSoftShadows, setSunSoftShadowAngles } from './directionalShadow/sunSoftShadow.js';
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
  positionalAtlas: ViewportShadowAtlas | null,
  tickMsec: number,
  maxTextureSize: number,
  tighterCasterCulling: boolean
): void {
  let shadedLights = sceneLights(scene);
  if (positionalAtlas) {
    fitGodotShadows(scene, camera, positionalAtlas, tickMsec, shadedLights, tighterCasterCulling);
    shadedLights = sceneLights(scene);
    setSunSoftShadowAngles(shadedLights, drawsDirectionalSoftShadows(shadedLights, camera));
  } else {
    // Godot still caps the visible directional lights when none casts a shadow.
    fitSceneDirectionalShadows(scene, camera, shadedLights, tighterCasterCulling);
  }
  // The atlases hold the projector rects the translated surfaces read.
  if (!areAtlasesUpdatedPerFrame()) updateTextureAtlases(maxTextureSize);
  publishSceneSuns(scene, shadedLights);
  publishScenePositionalLights(scene, shadedLights);
}

/** The page's one directional atlas at `directional_shadow/size`, which three shrinks to the GPU's limit. */
function useDirectionalShadowAtlasSize(): void {
  const { directionalSize } = useProjectSettings().shadows;
  // editor_node.cpp:490, light_storage.cpp:2556
  const side = useIsEditorHint() ? nextPowerOfTwo(directionalSize) : directionalSize;
  useLayoutEffect(() => sizeDirectionalShadowAtlas(side), [side]);
}

/** The light pass before each render of `scene`, in `atlas` outside a viewport pass. Null fits nothing. */
export function useSceneShadowFit(scene: THREE.Scene | null, atlas: PositionalShadowAtlasSettings): void {
  useDirectionalShadowAtlasSize();
  const getState = useThree((state) => state.get);
  const { shadows } = useViewQuality();
  const settings = useByValue(atlas, sameData);
  const tighterCasterCulling = projectTighterShadowCasterCulling(useProjectSettings().settings);
  // The first draw after a commit can already choose a program from the lights it pairs.
  useLayoutEffect(() => {
    if (!scene) return undefined;
    const ownAtlas = shadows ? new ViewportShadowAtlas(settings) : null;
    const stopObserving = observeSceneCamera(scene, (camera) => {
      prepareSceneLights(
        scene,
        camera,
        ownAtlas ? (renderUnderWay()?.shadowAtlas ?? ownAtlas) : null,
        performance.now(),
        getState().gl.capabilities.maxTextureSize,
        tighterCasterCulling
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
      ownAtlas?.dispose();
    };
  }, [scene, settings, getState, tighterCasterCulling, shadows]);
}

/** Mounted once per 3D canvas, for the canvas's own scene. */
export function SceneShadowFitter() {
  useSceneShadowFit(
    useThree((state) => state.scene),
    useRootViewportDescription().positionalShadowAtlas
  );
  return null;
}
