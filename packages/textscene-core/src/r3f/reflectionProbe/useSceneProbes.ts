/**
 * Holds its scene's probes while a ReflectionProbe component is mounted, and drives them once a
 * frame. The first holder drives, so a scene with several probes updates them once.
 */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { memoisedImport } from '../../resources/memoisedImport.js';
import { useLazyModuleState } from '../../resources/useLazyModule.js';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { useNodesHandler } from '../canvasRenderer/canvasNodesHandler.js';
import { isViewWorking, WorkBetweenFrames } from '../sceneWork.js';
import { SceneHolding } from '../sceneHolding.js';
import { useSceneHolder } from '../useSceneHolder.js';
import { warnOnce } from '../../utils/warnOnce.js';
import { useProjectClearColor } from '../useProjectClearColor.js';
import type * as THREE from 'three';
import { SceneProbes, type ProbeFrame } from './sceneProbes.js';
import type { ReflectionProbes } from '../../shaders/spatial/reflectionProbes.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { projectFastFilterQuality } from '../../parser/projectSettingsParser.js';
import { useViewportDescription } from '../viewportRender/viewportDescriptionContext.js';
import { isFirstLoadHeld } from '../firstLoad/firstLoadGate.js';
import { noteFramesToConverge, probesAwaitingCapture } from '../viewStatus/awaitedWork.js';
import { observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { renderUnderWay } from '../viewportRender/worldRender.js';

const probesOfScenes = new SceneHolding((scene, renderer) => new SceneProbes(renderer, scene));

/**
 * The probes a translated surface of `scene` reads in this render, or none.
 * @perFrame
 */
export function sceneReflectionProbes(scene: THREE.Scene): ReflectionProbes | undefined {
  return probesOfScenes.of(scene)?.shownToTranslated();
}

/**
 * Whether `scene` held a visible probe at its last update, shown or not: a capture keeps its views' program.
 * @perFrame
 */
export function sceneHoldsReflectionProbes(scene: THREE.Scene): boolean {
  return probesOfScenes.of(scene)?.holdsProbes() ?? false;
}

/** @perFrame */
export function sceneProbeCount(scene: THREE.Scene): number {
  return probesOfScenes.of(scene)?.heldCount() ?? 0;
}

/** Imported by the first probe only: its bake draws Godot's compute stages, which hold three's TSL. */
const loadProbeBake = memoisedImport(() => import('../../shaders/sky/radiance/skyLayers.js'));

const PROBE_BAKE_LOAD_FAILURE =
  '[ReflectionProbe] The previewer could not load its probe bake, so no probe captures. Reload to try again.';
const NODES_HANDLER_LOAD_FAILURE =
  '[ReflectionProbe] The previewer could not load its node shaders, so no probe captures. Reload to try again.';

export function useSceneProbes(): void {
  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const work = useViewWork();
  const workBetweenFrames = useMemo(() => new WorkBetweenFrames(work), [work]);
  const loaded = useLazyModuleState(loadProbeBake, true);
  const nodesHandler = useNodesHandler(gl);
  const bake = typeof loaded === 'object' && loaded !== null ? loaded.module : null;
  const isBakeReady = nodesHandler === 'ready' && bake !== null;
  const loadFailure =
    loaded === 'failed'
      ? PROBE_BAKE_LOAD_FAILURE
      : nodesHandler === 'failed'
        ? NODES_HANDLER_LOAD_FAILURE
        : null;
  useEffect(() => {
    if (isBakeReady) invalidate();
    else if (loadFailure) warnOnce(loadProbeBake, loadFailure, loadFailure);
  }, [isBakeReady, loadFailure, invalidate]);
  const frame = useRef<ProbeFrame>(null!);
  frame.current = {
    clearColor: useProjectClearColor(),
    viewport: useViewportDescription(),
    fastFilterQuality: projectFastFilterQuality(useProjectSettings().settings),
    bakeAtlasLayers: isBakeReady ? bake.bakeAtlasLayers : null,
  };
  const holder = useSceneHolder(probesOfScenes);

  // Held frames are not counted: a capture on the first drawn frame breaks the probe goldens.
  useFrame(() => {
    const isWorking = workBetweenFrames.takeBegun() || isViewWorking(work);
    if (isFirstLoadHeld(gl)) return;
    const probes = probesOfScenes.drivenBy(scene, holder);
    if (!probes) return;
    probes.update(isWorking, frame.current);
    // A failed bake never captures, so it holds no view pending.
    probesAwaitingCapture.note(gl, scene, loadFailure === null && probes.hasUncapturedProbe());
  });
  useEffect(() => () => probesAwaitingCapture.note(gl, scene, false), [gl, scene]);
  useEffect(
    () =>
      // A render moves the probes and draws the sky, so only its end knows what the next frame captures.
      observeSceneRenderEnd(scene, () => {
        if (renderUnderWay()?.probeCapture) return;
        workBetweenFrames.endFrame();
        const framesToConverge = probesOfScenes.drivenBy(scene, holder)?.framesToCapture() ?? 0;
        if (framesToConverge === 0) return;
        noteFramesToConverge(gl, framesToConverge);
        invalidate();
      }),
    [gl, scene, holder, invalidate, workBetweenFrames]
  );
}
