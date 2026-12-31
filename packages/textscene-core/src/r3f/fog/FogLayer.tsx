/**
 * Draws an Environment's depth fog and volumetric fog into its scene. The fog readies itself for
 * each render of the scene, through whichever camera renders it, so the main view, a SubViewport
 * pass, a screenshot and a reflection probe capture each get their own, while its Environment is on
 * the scene (`sceneEnvironment.tsx`).
 */

import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { projectVolumetricFogSettings } from '../../parser/projectSettingsParser.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { registerEnvironmentPart, useEnvironmentKey } from '../environment/sceneEnvironment.js';
import { followSceneExposure } from '../exposure/sceneExposure.js';
import { readShadowMaps } from '../../shaders/shadows/shadowPass.js';
import { TrackedObjects } from '../trackedObjects.js';
import { isMesh } from '../../shaders/pipeline/drawable.js';
import { isLight } from '../../shaders/shadows/isLight.js';
import { renderedDebugDraw } from '../debugDraw/renderedDebugDraw.js';
import { renderUnderWay } from '../viewportRender/worldRender.js';
import { captureFog, finishFog, prepareFog, type FogSettings } from './fogFrame.js';
import { acquireVolumetricFogPass } from './sharedVolumetricFogPass.js';
import { noteFramesToConverge } from '../viewStatus/awaitedWork.js';
import { perObject } from '@textscene/utils/perObject';
import { isFogVolume, type FogVolumeObject } from './fogVolumeObject.js';
import type { DepthFog, VolumetricFog } from '../../resources/environment/types.js';

interface FogLayerProps {
  depth: DepthFog | null;
  volumetric: VolumetricFog | null;
}

/** Depth fog reads no shadow and draws no FogVolume, so it leaves both untracked. */
const NO_CASTERS: readonly THREE.Mesh[] = [];
const NO_VOLUMES: readonly FogVolumeObject[] = [];
const NO_LIGHTS: readonly THREE.Light[] = [];

export function FogLayer({ depth, volumetric }: FogLayerProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const environment = useEnvironmentKey();
  const { settings: projectSettings } = useProjectSettings();
  const project = useMemo(() => projectVolumetricFogSettings(projectSettings), [projectSettings]);
  // Read at each render, so a new setting reaches the next render with the pass and the
  // volume's history kept.
  const current: FogSettings = { depth, volumetric, project };
  const settings = useRef(current);
  settings.current = current;

  useEffect(() => {
    const fog = sceneFogOf(scene);
    return registerEnvironmentPart(scene, environment, () => {
      const previousFog = scene.fog;
      scene.fog = fog;
      return () => {
        scene.fog = previousFog;
      };
    });
  }, [scene, environment]);

  useEffect(() => {
    const { pass, release } = acquireVolumetricFogPass(gl, scene);
    const lights = new TrackedObjects(scene, isLight);
    const casters = new TrackedObjects(scene, isMesh);
    const volumes = new TrackedObjects(scene, isFogVolume);
    // Written by each render before the fog prepares for it.
    let exposure = 1;
    /** @perFrame */
    const prepare = (camera: THREE.Camera) => {
      const capture = renderUnderWay()?.probeCapture;
      const fog = capture ? captureFog(settings.current, capture.isInterior) : settings.current;
      const isVolumetric = fog.volumetric !== null;
      const objects = {
        lights: renderedDebugDraw().sceneLists === 'unlit' ? NO_LIGHTS : lights.current(),
        casters: isVolumetric ? casters.current() : NO_CASTERS,
        volumes: isVolumetric ? volumes.current() : NO_VOLUMES,
        exposure,
      };
      const framesToConverge = prepareFog(gl, scene, camera, fog, pass, objects);
      if (framesToConverge === 0) return;
      noteFramesToConverge(gl, framesToConverge);
      invalidate();
    };
    const stopRegistering = registerEnvironmentPart(scene, environment, () => {
      // After the shadow pass, so the fog reads this render's shadow maps, and each light's distance
      // fade for this camera, which the scene's observers wrote before it.
      const stopFollowing = followSceneExposure(scene, (drawn) => {
        exposure = drawn ?? 1;
      });
      const stopPreparing = readShadowMaps(gl, scene, prepare);
      const stopFinishing = observeSceneRenderEnd(scene, finishFog);
      return () => {
        stopFollowing();
        stopPreparing();
        stopFinishing();
      };
    });
    return () => {
      stopRegistering();
      lights.dispose();
      casters.dispose();
      volumes.dispose();
      release();
    };
  }, [gl, scene, environment, invalidate]);

  return null;
}

/**
 * The fog every Environment of a scene shows. three compiles its fog chunks only under a scene fog,
 * and its own terms stay unread, since the patched chunks draw Godot's fog from the shared fog
 * uniforms. One per scene: three compares the fog by identity, so a pass that puts another fogged
 * Environment on would otherwise resolve every program again.
 */
const sceneFogOf = perObject((_scene: THREE.Scene) => new THREE.FogExp2(0x000000, 0));
