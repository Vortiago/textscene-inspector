import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import {
  projectAmbientOcclusionSettings,
  projectDrawsDepthPrepass,
  projectIndirectLightingSettings,
  projectSubsurfaceScatteringSettings,
  projectTracesHalfSizeReflections,
} from '../../parser/projectSettingsParser.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { useViewQuality } from '../viewShow/ViewShowContext.js';
import { sceneTransformRevision } from '../sceneCull/renderScene3D.js';
import { observeSceneCamera, observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { registerEnvironmentPart, type Environment } from '../environment/sceneEnvironment.js';
import type {
  ScreenSpaceAmbientOcclusion,
  ScreenSpaceIndirectLighting,
  ScreenSpaceReflection,
} from '../../resources/environment/types.js';
import { moduleOf, useLazyModuleState } from '../../resources/useLazyModule.js';
import { useNodesHandler } from '../canvasRenderer/canvasNodesHandler.js';
import { loadOcclusionDraw } from '../screenSpaceAmbientOcclusion/occlusionDraw.js';
import { loadIndirectLightDraw } from '../screenSpaceIndirectLighting/indirectLightDraw.js';
import { loadDepthDraw } from './depthDraw.js';
import { loadLastFrameDraw } from './lastFrameDraw.js';
import { loadReflectionDraw } from '../screenSpaceReflection/reflectionDraw.js';
import { SceneScreenSpaceEffects, type ScreenSpaceSettings } from './sceneScreenSpaceEffects.js';
import { scattersInProject } from '../../godot/rendering/environment/subsurfaceScattering.js';

interface ScreenSpaceEffectsLayerProps {
  ssr: ScreenSpaceReflection | null;
  ssao: ScreenSpaceAmbientOcclusion | null;
  ssil: ScreenSpaceIndirectLighting | null;
  /** Null for a world with none, which still scatters (`render_forward_clustered.cpp:1928-1933`). */
  environment: Environment | null;
}

export function ScreenSpaceEffectsLayer({ ssr, ssao, ssil, environment }: ScreenSpaceEffectsLayerProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const hierarchy = useOptionalHierarchy();
  const host = hierarchy?.scene;
  const work = useViewWork();
  const quality = useViewQuality();
  const invalidate = useThree((state) => state.invalidate);
  const drawsContinuously = useThree((state) => state.frameloop === 'always');
  const { settings: projectSettings } = useProjectSettings();
  const isHalfSizeReflection = useMemo(
    () => projectTracesHalfSizeReflections(projectSettings),
    [projectSettings]
  );
  const ssaoProject = useMemo(() => projectAmbientOcclusionSettings(projectSettings), [projectSettings]);
  const ssilProject = useMemo(() => projectIndirectLightingSettings(projectSettings), [projectSettings]);
  const drawsDepthPrepass = useMemo(() => projectDrawsDepthPrepass(projectSettings), [projectSettings]);
  const sssProject = useMemo(() => projectSubsurfaceScatteringSettings(projectSettings), [projectSettings]);
  // Scattering loads the node passes' handler at its first surface, so a scene with none keeps TSL off.
  const isNodesHandlerReady = useNodesHandler(gl, !!ssr || !!ssao || !!ssil) === 'ready';
  const loadedOcclusion = moduleOf(useLazyModuleState(loadOcclusionDraw, !!ssao));
  const loadedLight = moduleOf(useLazyModuleState(loadIndirectLightDraw, !!ssil));
  const loadedDepth = moduleOf(useLazyModuleState(loadDepthDraw, !!ssao || !!ssil));
  const loadedLastFrame = moduleOf(useLazyModuleState(loadLastFrameDraw, !!ssr || !!ssil));
  const loadedReflection = moduleOf(useLazyModuleState(loadReflectionDraw, !!ssr));
  const occlusionDraw = isNodesHandlerReady ? loadedOcclusion : null;
  const lightDraw = isNodesHandlerReady ? loadedLight : null;
  const depthDraw = isNodesHandlerReady ? loadedDepth : null;
  const lastFrameDraw = isNodesHandlerReady ? loadedLastFrame : null;
  const reflectionDraw = isNodesHandlerReady ? loadedReflection : null;
  useEffect(
    () => invalidate(),
    [isNodesHandlerReady, occlusionDraw, lightDraw, depthDraw, lastFrameDraw, reflectionDraw, invalidate]
  );
  // Read at each render, so a new setting reaches the next render with each buffer's history kept.
  const current: ScreenSpaceSettings = {
    reflection: ssr && reflectionDraw && { ssr, isHalfSize: isHalfSizeReflection, draw: reflectionDraw },
    occlusion: ssao && occlusionDraw && { ssao, project: ssaoProject, draw: occlusionDraw },
    indirectLight: ssil && lightDraw && { ssil, project: ssilProject, draw: lightDraw },
    depth: depthDraw && { project: ssaoProject, draw: depthDraw },
    lastFrame: lastFrameDraw && {
      drawsContinuously,
      source: hierarchy?.sceneGraph ?? null,
      draw: lastFrameDraw,
      get revision() {
        return host?.revision() ?? 0;
      },
      get transforms() {
        return sceneTransformRevision(scene);
      },
      quality,
      work,
    },
    drawsDepthPrepass,
    scattering: scattersInProject(sssProject) ? sssProject : null,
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
    const show = () => {
      showSentinels(true);
      const stopBeginning = observeSceneCamera(scene, (_camera, target) => effects.begin(target));
      const stopEnding = observeSceneRenderEnd(scene, effects.end);
      return () => {
        stopBeginning();
        stopEnding();
        showSentinels(false);
      };
    };
    const stopRegistering = environment ? registerEnvironmentPart(scene, environment, show) : show();
    return () => {
      stopRegistering();
      scene.remove(...sentinels);
      effects.dispose();
    };
  }, [gl, scene, environment, invalidate]);

  return null;
}
