/**
 * `<SkyLayer>`: mounts a Godot sky as the scene's background and IBL, and shows its radiance to every
 * lit material and both fogs before each render of the scene, and black after it (`skyRadiance.ts`),
 * while its Environment is on the scene (`sceneEnvironment.tsx`).
 * Godot's sky shader draws the discs of the first four DirectionalLights that are not Light Only as
 * `LIGHT0..3`. The lights are read from the rendered three.js scene, where an instanced or GLB light
 * has its real world transform. The world's exposure and `background_energy_multiplier` scale the
 * sky as Godot does: the background and each disc once, and the ambient and the reflection twice,
 * since Godot bakes the radiance at both and a surface reads it at both again
 * (`render_forward_clustered.cpp:1993`, `render_scene_data_rd.cpp:169`, `:241-246`, `sky.cpp:1086`).
 */

import { globalTextureOf, useGlobalTexturesKey } from '../shaderGlobals/useGlobalTexturesKey';
import { useTiledUploads } from '../tiledUpload/useTiledUploads';
import { useShaderGlobals } from '../shaderGlobals/ShaderGlobalsScope';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { visibleInTree } from '../visibleInTree';
import { useContextRestores } from '../hooks/useContextRestores';
import { useFrame, useThree } from '@react-three/fiber';
import type { AuthoredSky, ShaderSkyProperties } from '../../resources/sky/types';
import type { SkyLight } from '../../resources/sky/build';
import {
  lightDataKey,
  NO_SKY_LIGHT_DATA,
  noteSkyLights,
  type SkyLightData,
  skyLightDataAt,
  skyLightEnergy,
  skyLightSize,
} from './skyLight';
import { skyEuler } from './skyRotation';
import { hideShownSky } from './skyRadiance';
import {
  compatibilitySkyUpdatePlan,
  holdSkyBake,
  radianceUpdateOf,
  type SkyLightsRead,
  skyUpdatePlan,
} from './skyBake';
import { ENVIRONMENT_DEFAULT_TONE_MAPPING } from '../../godot/rendering/environment/toneMapping';
import type { CubemapToneMapping } from '../../shaders/sky/cubemapSkyBindings';
import { rendererOf } from '../../shaders/preprocessor/renderingMethod';
import {
  beginSkyRadianceStep,
  finishSkyRadianceStep,
  isSkyRadianceBehind,
  noteSkyFrame,
  restartSkyClock,
  type SkyRadianceUpdate,
  type SkyRender,
} from '../../godot/rendering/environment/skyRadianceUpdate';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { renderUnderWay } from '../viewportRender/worldRender';
import {
  noteRealTimeSkyState,
  takeRealTimeCaptureRender,
  takeRealTimeCaptureRenders,
} from '../reflectionProbe/realTimeCaptures';
import { ENVIRONMENT_SWITCH } from './environmentSwitch';
import { observeSceneRenderEnd } from '../sceneRenderCamera';
import { useExposureFactor } from '../environment/worldExposure';
import { followSceneExposure, worldExposureOfScene } from '../exposure/sceneExposure';
import {
  noteEnvironmentChange,
  registerEnvironmentPart,
  useEnvironmentKey,
} from '../environment/sceneEnvironment';
import { showSkyBackground } from './skyBackground';
import { useShaderTextures, type ShaderTextures } from '../shaderTextures/shaderTextures';
import { useProjectShaderOptions } from '../projectShaderOptions';
import { useShaderSkyErrorReport } from './shaderSkyError';
import { useReadSky } from './readSky';
import { useSkyTranslator } from './skyTranspiler';
import { useShaderErrorReport } from '../viewStatus/shaderErrorReport';
import { skiesBehindChange } from '../viewStatus/awaitedWork';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { projectFastFilterQuality, projectSampling } from '../../parser/projectSettingsParser';
import { isLiveTarget, liveTargetDrawCount } from '../liveTargets';
import type { Vector3 } from '../../godot/math/vector';
import { withFrameStep } from '../frameProfile/frameProfile';
import { changingTexturesOf } from '../../shaders/uniforms/changingBacking';
import { ShownBackings } from './shownBackings';
import { useFrameState } from '../frameState/useFrameState';

interface SkyLayerProps {
  sky: AuthoredSky;
  /**
   * `background_energy_multiplier`, which scales the drawn background once and the radiance twice:
   * the bake holds it, and each surface reads the radiance at it again, whatever the ambient source.
   */
  energyMultiplier?: number;
  intensity?: number;
  /**
   * `ambient_light_sky_contribution`: the sky's share of the ambient, 0 when the ambient
   * comes from elsewhere.
   */
  contribution?: number;
  /** Whether the ambient source is this sky, which surfaces read even at a share of 0. */
  isAmbientSource?: boolean;
  /** Whether surfaces reflect this sky: false under a reflection source that gives them none. */
  reflects?: boolean;
  /**
   * Whether this sky also paints the background. Godot's ambient can come from
   * the sky while the background shows something else (`AmbientSource.SKY`
   * over a colour background).
   */
  asBackground?: boolean;
  /** `sky_rotation`, which turns the background and the light the sky gives. */
  rotation: Vector3;
  /** Whether the fog scatters the sun, which reads the lights for any sky (`sky.cpp:1053`). */
  fogScattersSun?: boolean;
  /** The environment's tone mapping, which a gl_compatibility project bakes into its radiance cube. */
  toneMapping?: CubemapToneMapping;
}

/** Godot's sky shader has four light slots. The other lights do not reach it. */
const LIGHT_SLOTS = 4;

/** Scratch for one render's camera origin. */
const cameraOrigin = new THREE.Vector3();

export function SkyLayer({
  sky: authoredSky,
  energyMultiplier = 1,
  intensity,
  contribution = 1,
  isAmbientSource = true,
  reflects = true,
  asBackground = true,
  rotation,
  fogScattersSun = false,
  toneMapping = ENVIRONMENT_DEFAULT_TONE_MAPPING,
}: SkyLayerProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const exposure = useExposureFactor();
  const environment = useEnvironmentKey();

  const { lightsRead, areLightsRead } = useSkyLights(scene);
  const contextRestores = useContextRestores(gl);
  const { x: rotationX, y: rotationY, z: rotationZ } = rotation;
  // Refs, not effect dependencies: a new share or reflection source needs no new bake.
  const contributionRef = useRef(contribution);
  contributionRef.current = contribution;
  const isAmbientSourceRef = useRef(isAmbientSource);
  isAmbientSourceRef.current = isAmbientSource;
  const reflectsRef = useRef(reflects);
  reflectsRef.current = reflects;

  const shaderOptions = useProjectShaderOptions(authoredSky.material);
  const isCompatibility = rendererOf(shaderOptions?.renderingMethod ?? 'forward_plus') === 'gl_compatibility';
  const { mode: toneMode, exposure: toneExposure, white: toneWhite, agxContrast } = toneMapping;
  const { transpiler, isReady: isTranslatorReady, loadFailure } = useSkyTranslator(gl);
  useShaderErrorReport(loadFailure);
  const sky = useReadSky(authoredSky, transpiler, shaderOptions);
  const skyMaterial = sky?.material ?? null;
  const [textures, textureSlots] = useShaderTextures(
    useMemo(() => shaderTexturesOf(skyMaterial), [skyMaterial])
  );
  useShaderSkyErrorReport(sky?.material ?? null, transpiler, shaderOptions);
  const { settings } = useProjectSettings();
  const sampling = useMemo(() => projectSampling(settings), [settings]);
  const fastFilterQuality = projectFastFilterQuality(settings);
  const globals = useShaderGlobals();
  const globalTextures = useGlobalTexturesKey(globals, skyMaterial?.usage.globalSamplers ?? NO_NAMES);
  const upload = useMemo(() => {
    if (!skyMaterial || !shaderOptions || !transpiler) return null;
    const values = { ...textures };
    for (const name of skyMaterial.usage.globalSamplers) {
      const source = globals && globalTextureOf(globals, name);
      if (source) values[name] = source;
      else delete values[name];
    }
    const sources = Object.values(values)
      .flat()
      .filter((texture): texture is THREE.Texture => !!texture);
    const holdViews = (tiled: readonly THREE.Texture[]) =>
      transpiler.holdSkySamplerViews(skyMaterial, shaderOptions, sampling, values, tiled);
    return { sources, holdViews };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the global store changes in place.
  }, [skyMaterial, shaderOptions, transpiler, sampling, textures, globals, globalTextures]);
  const sources = upload?.sources ?? NO_SOURCES;
  const areTexturesDrawn = useAreLiveTexturesDrawn(sources);
  const areTexturesUploaded = useTiledUploads(sources, upload?.holdViews);

  useEffect(() => {
    // A bake before the first frame reads the lights would bake again unseen, at the cost of a whole bake.
    if (!areLightsRead || !lightsRead.current) return undefined;
    // A bake samples each texture once, so it waits for the pass to draw a live target.
    if (!areTexturesDrawn || !areTexturesUploaded) return undefined;
    // A sky waits for the transpiler, the nodes handler, and its parse options with their decoders.
    if (!sky || !shaderOptions || !transpiler || !isTranslatorReady) return undefined;

    const lights = lightsRead.current;
    const skyRotation = skyEuler({ x: rotationX, y: rotationY, z: rotationZ });
    const input = {
      sky,
      lights,
      textures,
      shaderOptions,
      sampling,
      fastFilterQuality,
      globals: globals ?? undefined,
      globalTextures,
      buildEnvironment: transpiler.buildShaderSkyEnvironment,
      asBackground,
      energyMultiplier: energyMultiplier * (intensity ?? 1),
      rotation: skyRotation,
      ...(isCompatibility && {
        toneMapping: { mode: toneMode, exposure: toneExposure, white: toneWhite, agxContrast },
      }),
    };
    const { bake, release } = holdSkyBake(gl, input, contextRestores);
    const update = radianceUpdateOf(sky);
    const plan = isCompatibility
      ? compatibilitySkyUpdatePlan(sky, fogScattersSun)
      : skyUpdatePlan(sky, fogScattersSun);
    const readsLights = sky.material.usage.light || fogScattersSun;
    const lightDataAt = (read: SkyLightsRead, drawn: number): SkyLightData =>
      readsLights ? skyLightDataAt(read.lights, read.key, drawn) : NO_SKY_LIGHT_DATA;
    const firstExposure = update.baked?.exposure ?? exposure;
    const radiance = bake.bakeNow(firstExposure, lightDataKey(lightDataAt(lights, firstExposure)));
    let notedLights = lightDataAt(lights, firstExposure).lights;
    if (!radiance) {
      release();
      return undefined;
    }

    // A surface reads each layer at its bake's energy times its own (`scene_forward_clustered.glsl:1756`).
    /** @perFrame */
    const renderAt = (drawn: number): SkyRender => ({
      exposure: drawn,
      brightness: energyMultiplier * (intensity ?? 1) * drawn,
    });
    const frameReads = sky.material.usage;
    const isFrameRead = frameReads.time || frameReads.position;
    const changingTextures = changingTexturesOf(Object.values(textures));
    const shownBackings = new ShownBackings(changingTextures);
    const isDrawnEachBake = isFrameRead || changingTextures.length > 0;
    const shaderTime = canvasShaderTime(gl);
    let seenJumps = shaderTime.jumps;
    let wasDirtied = false;
    const stepRadiance = (render: SkyRender, camera?: THREE.Camera) => {
      const read = lightsRead.current!;
      bake.followLights(read);
      const lightData = lightDataAt(read, render.exposure);
      const isLightDirtied = noteSkyLights(gl, lightData.lights, lightData.exposure);
      if (shaderTime.jumps !== seenJumps) {
        seenJumps = shaderTime.jumps;
        restartSkyClock(update);
      }
      const isFrameDirtied =
        !!camera &&
        isFrameRead &&
        noteSkyFrame(update, frameReads, shaderTime.time, camera.getWorldPosition(cameraOrigin));
      const isBackingDirtied = shownBackings.noteChange();
      const isDirtied = isLightDirtied || isFrameDirtied || isBackingDirtied;
      const isDirtiedEachRender = isDirtied && wasDirtied;
      wasDirtied = isDirtied;
      const step = beginSkyRadianceStep(update, plan, isDirtied);
      const position = update.previousPosition;
      const draw = { position, isDrawnEachBake, lightData: lightDataKey(lightData) };
      let isDrawn = false;
      withFrameStep(gl, 'Sky radiance', () => (isDrawn = bake.step(render, step, draw)));
      finishSkyRadianceStep(update, plan, render, step);
      // A sky dirtied in each render, as a TIME sky or two views at two exposures, never catches up.
      const isConverging = !isDrawnEachBake && !isDirtiedEachRender;
      skiesBehindChange.note(gl, update, isConverging && isSkyRadianceBehind(update, plan));
      noteRealTimeSkyState(scene, radianceStateOf(update, radiance.drawn.energies));
      // New lights note a change of the Environment, which probes capture again. An exposure alone does not.
      if (!isDrawn || isFrameRead || lightData.lights === notedLights) return;
      notedLights = lightData.lights;
      noteEnvironmentChange(scene, environment);
    };
    // The first view of a frame replays the ALWAYS faces ours skipped, at the world's exposure.
    const showForRender = (drawn: number | null, camera: THREE.Camera) => {
      const render = renderAt(drawn ?? 1);
      const capture = renderUnderWay()?.probeCapture;
      if (capture?.isInterior) return;
      if (capture?.isRealTime && takeRealTimeCaptureRender(scene)) stepRadiance(render);
      if (!capture) {
        const captureRenders = takeRealTimeCaptureRenders(scene);
        const world = renderAt(worldExposureOfScene(scene) ?? 1);
        for (let replayed = 0; replayed < captureRenders; replayed += 1) stepRadiance(world);
        stepRadiance(render, camera);
      }
      scene.environmentIntensity = render.brightness;
      bake.showLightsAt(render.exposure);
      radiance.background?.drawIn(scene, render.brightness, skyRotation);
      radiance.radiance.show({
        contribution: contributionRef.current,
        isAmbientSource: isAmbientSourceRef.current,
        isReflected: reflectsRef.current,
        energies: radiance.drawn.energies,
        energyMultiplier,
        ...(intensity !== undefined && {
          iblExposure: skyExposure(drawn, intensity, isCompatibility, radiance.drawn.energies[0] ?? 1),
        }),
      });
    };
    const stopRegistering = registerEnvironmentPart(scene, environment, () => {
      const previousEnvironment = scene.environment;
      const previousIntensity = scene.environmentIntensity;
      scene.environment = ENVIRONMENT_SWITCH;
      const stopShowingRadiance = followSceneExposure(scene, (drawn, camera) => showForRender(drawn, camera));
      const stopHidingRadiance = observeSceneRenderEnd(scene, hideShownSky);
      const stopShowingBackground = asBackground ? showSkyBackground(scene) : undefined;
      scene.environmentIntensity = renderAt(exposure).brightness;
      return () => {
        stopShowingRadiance();
        stopHidingRadiance();
        stopShowingBackground?.();
        scene.environment = previousEnvironment;
        scene.environmentIntensity = previousIntensity;
      };
    });

    return () => {
      stopRegistering();
      skiesBehindChange.note(gl, update, false);
      release();
    };
  }, [
    gl,
    scene,
    environment,
    sky,
    fogScattersSun,
    energyMultiplier,
    intensity,
    exposure,
    textures,
    shaderOptions,
    sampling,
    fastFilterQuality,
    globals,
    globalTextures,
    transpiler,
    isTranslatorReady,
    areTexturesDrawn,
    areTexturesUploaded,
    asBackground,
    areLightsRead,
    lightsRead,
    contextRestores,
    rotationX,
    rotationY,
    rotationZ,
    isCompatibility,
    toneMode,
    toneExposure,
    toneWhite,
    agxContrast,
  ]);

  return <>{textureSlots}</>;
}

const NO_TEXTURES_DRAWN: ReadonlySet<THREE.Texture> = new Set();
const NO_SOURCES: readonly THREE.Texture[] = [];
const NO_NAMES: readonly string[] = [];

/** A bake samples a live target once, so it waits for the target's first draw. */
function useAreLiveTexturesDrawn(textures: readonly THREE.Texture[]): boolean {
  const liveTextures = useMemo(() => textures.filter((texture) => isLiveTarget(texture)), [textures]);
  const [drawnTextures, setDrawnTextures] = useFrameState<ReadonlySet<THREE.Texture>>(NO_TEXTURES_DRAWN);
  const isDrawn = liveTextures.every((texture) => drawnTextures.has(texture));
  useFrame(() => {
    if (!isDrawn && haveAllDrawn(liveTextures)) setDrawnTextures(withTextures(drawnTextures, liveTextures));
  });
  return isDrawn;
}

/** @perFrame */
function haveAllDrawn(textures: readonly THREE.Texture[]): boolean {
  for (let index = 0; index < textures.length; index++) {
    if (liveTargetDrawCount(textures[index]!) === 0) return false;
  }
  return true;
}

/** @notPerFrame it runs once, when the live targets have all drawn */
function withTextures(
  drawn: ReadonlySet<THREE.Texture>,
  textures: readonly THREE.Texture[]
): ReadonlySet<THREE.Texture> {
  return new Set([...drawn, ...textures]);
}

/** The lights the sky draws, read every frame as Godot reads them in each render (`sky.cpp:1059-1143`). */
function useSkyLights(scene: THREE.Scene): {
  lightsRead: React.RefObject<SkyLightsRead | null>;
  areLightsRead: boolean;
} {
  const lightsRead = useRef<SkyLightsRead | null>(null);
  const [areLightsRead, setAreLightsRead] = useFrameState(false);
  useFrame(() => {
    const lights = directionalLights(scene);
    const key = skyLightsKey(lights);
    if (key === lightsRead.current?.key) return;
    lightsRead.current = { lights, key };
    setAreLightsRead(true);
  });
  return { lightsRead, areLightsRead };
}

/** @perFrame */
function skyLightsKey(lights: readonly SkyLight[]): string {
  let key = '';
  for (let index = 0; index < lights.length; index++) {
    const { direction: d, color: c, energy, size } = lights[index]!;
    key += `${index > 0 ? ';' : ''}${d.x},${d.y},${d.z},${c.r},${c.g},${c.b},${energy},${size}`;
  }
  return key;
}

/**
 * The scene's directional lights, as Godot's sky shader wants them: the
 * direction towards the light (where its disc appears), its colour, and its
 * energy. three's `DirectionalLight` shines from its own world position toward
 * its target's, so the sky direction is that vector reversed.
 * @perFrame
 */
function directionalLights(scene: THREE.Scene): SkyLight[] {
  const lights: SkyLight[] = [];
  collectDirectionalLights(scene, lights);
  return lights;
}

/** Scratch for the light being read, written only by `collectDirectionalLights`. */
const lightFrom = new THREE.Vector3();
const lightTo = new THREE.Vector3();

/** Walks in tree order while `lights` holds fewer than `LIGHT_SLOTS`. */
function collectDirectionalLights(object: THREE.Object3D, lights: SkyLight[]): void {
  appendDirectionalLight(object, lights);
  for (let index = 0; index < object.children.length; index++) {
    collectDirectionalLights(object.children[index]!, lights);
  }
}

/** @perFrame */
function appendDirectionalLight(object: THREE.Object3D, lights: SkyLight[]): void {
  if (lights.length >= LIGHT_SLOTS) return;
  if (!(object as THREE.DirectionalLight).isDirectionalLight) return;
  // The walk enters hidden subtrees, which three skips when lighting, so a hidden light draws no disc.
  if (!visibleInTree(object)) return;
  const light = object as THREE.DirectionalLight;
  const energy = skyLightEnergy(light);
  if (energy === null) return;

  light.getWorldPosition(lightFrom);
  light.target.getWorldPosition(lightTo);
  const direction = lightFrom.clone().sub(lightTo);
  if (direction.lengthSq() === 0) direction.set(0, 1, 0);

  lights.push({
    direction: direction.normalize(),
    color: light.color.clone(),
    // `sky.cpp` sets `sky_light_data.energy` from LIGHT_PARAM_ENERGY with no PI, unlike the scene shader.
    energy,
    size: skyLightSize(light),
  });
}

/** The texture parameters of the sky's shader, or null while the transpiler reads it. */
function shaderTexturesOf(material: ShaderSkyProperties | null): ShaderTextures | null {
  if (!material) return null;
  return { references: material.textures, samplers: material.usage.samplers };
}

/**
 * What the next render's step starts from: the layer energies and Godot's update state (`sky.cpp:1263`).
 * @perFrame
 */
function radianceStateOf(update: SkyRadianceUpdate, energies: readonly number[]): string {
  return `${energies.join()}|${update.processingLayer}|${update.isDirty}|${update.baked?.exposure}`;
}

// Forward+ bakes unit luminance (sky.cpp:1356), GLES3 bakes brightness (rasterizer_scene_gles3.cpp:1024).
function skyExposure(
  drawn: number | null,
  intensity: number,
  compatibility: boolean,
  brightness: number
): number {
  return drawn === null ? 1 : (drawn * intensity) / (compatibility ? Math.max(0.001, brightness) : 1);
}
