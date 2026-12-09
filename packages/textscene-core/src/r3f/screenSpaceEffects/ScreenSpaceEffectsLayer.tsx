/**
 * Draws an Environment's screen-space effects into its scene, for each render through whichever
 * camera renders it, while its Environment is on the scene (`sceneEnvironment.tsx`).
 */

import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import {
  projectAmbientOcclusionSettings,
  projectDrawsDepthPrepass,
  projectTracesHalfSizeReflections,
} from '../../parser/projectSettingsParser.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { observeSceneCamera, observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { registerEnvironmentPart, useEnvironmentKey } from '../environment/sceneEnvironment.js';
import type {
  ScreenSpaceAmbientOcclusion,
  ScreenSpaceReflection,
} from '../../resources/environment/types.js';
import { moduleOf, useLazyModuleState } from '../../resources/useLazyModule.js';
import { useNodesHandler } from '../canvasRenderer/canvasNodesHandler.js';
import { loadOcclusionDraw } from '../screenSpaceAmbientOcclusion/occlusionDraw.js';
import { loadDepthDraw } from './depthDraw.js';
import { loadReflectionDraw } from '../screenSpaceReflection/reflectionDraw.js';
import { SceneScreenSpaceEffects, type ScreenSpaceSettings } from './sceneScreenSpaceEffects.js';

interface ScreenSpaceEffectsLayerProps {
  ssr: ScreenSpaceReflection | null;
  ssao: ScreenSpaceAmbientOcclusion | null;
}

export function ScreenSpaceEffectsLayer({ ssr, ssao }: ScreenSpaceEffectsLayerProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const environment = useEnvironmentKey();
  const { settings: projectSettings } = useProjectSettings();
  const isHalfSizeReflection = useMemo(
    () => projectTracesHalfSizeReflections(projectSettings),
    [projectSettings]
  );
  const ssaoProject = useMemo(() => projectAmbientOcclusionSettings(projectSettings), [projectSettings]);
  const drawsDepthPrepass = useMemo(() => projectDrawsDepthPrepass(projectSettings), [projectSettings]);
  // Godot's passes are node passes, so none draws before the handler and their module load.
  const isNodesHandlerReady = useNodesHandler(gl) === 'ready';
  const loadedOcclusion = moduleOf(useLazyModuleState(loadOcclusionDraw, !!ssao));
  const loadedDepth = moduleOf(useLazyModuleState(loadDepthDraw, !!ssao));
  const loadedReflection = moduleOf(useLazyModuleState(loadReflectionDraw, !!ssr));
  const occlusionDraw = isNodesHandlerReady ? loadedOcclusion : null;
  const depthDraw = isNodesHandlerReady ? loadedDepth : null;
  const reflectionDraw = isNodesHandlerReady ? loadedReflection : null;
  useEffect(() => invalidate(), [occlusionDraw, depthDraw, reflectionDraw, invalidate]);
  // Read at each render, so a new setting reaches the next render with each buffer's history kept.
  const current: ScreenSpaceSettings = {
    reflection: ssr && reflectionDraw && { ssr, isHalfSize: isHalfSizeReflection, draw: reflectionDraw },
    occlusion: ssao && occlusionDraw && { ssao, project: ssaoProject, draw: occlusionDraw },
    depth: depthDraw && { project: ssaoProject, draw: depthDraw },
    drawsDepthPrepass,
  };
  const settings = useRef<ScreenSpaceSettings>(current);
  settings.current = current;

  useEffect(() => {
    const effects = new SceneScreenSpaceEffects(gl, () => settings.current, invalidate);
    const sentinels = [effects.firstSentinel, effects.lastSentinel];
    const showSentinels = (isShown: boolean) => sentinels.forEach((sentinel) => (sentinel.visible = isShown));
    // Shown, not added, by each pass: an add would tell every tracker of the scene that it changed.
    showSentinels(false);
    scene.add(...sentinels);
    const stopRegistering = registerEnvironmentPart(scene, environment, () => {
      showSentinels(true);
      const stopBeginning = observeSceneCamera(scene, (_camera, target) => effects.begin(target));
      const stopEnding = observeSceneRenderEnd(scene, effects.end);
      return () => {
        stopBeginning();
        stopEnding();
        showSentinels(false);
      };
    });
    return () => {
      stopRegistering();
      scene.remove(...sentinels);
      effects.dispose();
    };
  }, [gl, scene, environment, invalidate]);

  return null;
}
