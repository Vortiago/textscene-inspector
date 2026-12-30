import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Rgba } from '../../godot/math/math';
import type { Vector3 } from '../../godot/math/vector';
import { scaledRgb } from '../../utils/colorParser';
import { registerEnvironmentPart, useEnvironmentKey } from '../environment/sceneEnvironment';
import { followSceneExposure } from '../exposure/sceneExposure';
import { useShaderErrorReport } from '../viewStatus/shaderErrorReport';
import { renderClearsBlack, renderUnderWay } from '../viewportRender/worldRender';
import { cameraCullMask } from '../visualLayers';
import { ExposedSkyLights, readSkyLights, type SceneSkyLights } from './sceneSkyLights';
import { showSkyBackground } from './skyBackground';
import { skyEuler } from './skyRotation';
import { useSkyTranslator } from './skyTranspiler';

interface FogOnlySkyProps {
  /** The sRGB background colour, which carries `background_energy_multiplier`. */
  color: Rgba;
  energyMultiplier: number;
  ignoresExposure: boolean;
  /** BG_CLEAR_COLOR, whose viewport may clear to black and so draws no fog over it. */
  isClearColor: boolean;
  /** `sky.cpp:1053` */
  fogScattersSun: boolean;
  rotation: Vector3;
}

/** A fogged colour background scaled twice by exposure (`render_forward_clustered.cpp:2045`). */
export function FogOnlySky({
  color,
  energyMultiplier,
  ignoresExposure,
  isClearColor,
  fogScattersSun,
  rotation,
}: FogOnlySkyProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const environment = useEnvironmentKey();
  const { transpiler, isReady, loadFailure } = useSkyTranslator(gl);
  useShaderErrorReport(loadFailure);
  const { x: rotationX, y: rotationY, z: rotationZ } = rotation;

  const sceneSuns = useRef<SceneSkyLights | null>(null);
  // Outside a render, which scales the intensity a light with no declared sky energy is read from.
  useFrame(() => {
    if (fogScattersSun) sceneSuns.current = readSkyLights(scene, sceneSuns.current);
  });

  useEffect(() => {
    if (!transpiler || !isReady) return undefined;
    const sky = transpiler.buildFogOnlySky();
    const skyRotation = skyEuler({ x: rotationX, y: rotationY, z: rotationZ });
    let shownFactor = Number.NaN;
    /** @perFrame */
    const drawAt = (factor: number) => {
      if (factor !== shownFactor) sky.setClearColor(scaledRgb(color, factor));
      shownFactor = factor;
      sky.background.drawIn(scene, energyMultiplier * factor, skyRotation);
    };
    const exposedSuns = new ExposedSkyLights();
    let shownKey: string | null = null;
    let shownExposure = 0;
    /** @perFrame */
    const showSuns = (camera: THREE.Camera, exposure: number) => {
      if (!sceneSuns.current) return;
      const { lights, key } = sceneSuns.current.seenBy(cameraCullMask(camera));
      if (key === shownKey && exposure === shownExposure) return;
      shownKey = key;
      shownExposure = exposure;
      sky.background.setLights(exposedSuns.at(lights, exposure));
    };
    if (fogScattersSun) sceneSuns.current = readSkyLights(scene, sceneSuns.current);
    const stopRegistering = registerEnvironmentPart(scene, environment, () => {
      const stopShowing = showSkyBackground(scene);
      const stopFollowing = followSceneExposure(scene, (drawn, camera) => {
        // An interior capture keeps the clear colour its stage drew (`captureStage.ts`).
        if (renderUnderWay()?.probeCapture?.isInterior) return;
        if (isClearColor && renderClearsBlack()) return;
        if (fogScattersSun) showSuns(camera, drawn ?? 1);
        drawAt(ignoresExposure ? 1 : (drawn ?? 1));
      });
      return () => {
        stopFollowing();
        stopShowing();
      };
    });
    return () => {
      stopRegistering();
      sky.background.dispose();
    };
  }, [
    transpiler,
    isReady,
    scene,
    environment,
    color,
    energyMultiplier,
    ignoresExposure,
    isClearColor,
    fogScattersSun,
    rotationX,
    rotationY,
    rotationZ,
  ]);
  return null;
}
