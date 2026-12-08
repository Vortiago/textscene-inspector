import * as THREE from 'three';
import { sceneBackBuffers } from '../backBuffers/sceneBackBufferPasses.js';
import { sceneReflectionProbes } from '../reflectionProbe/useSceneProbes.js';
import { decideStoredDepthRead } from '../directionalShadow/storedDepthRead.js';
import {
  generatedUnDrawnMessage,
  spatialShaderName,
  unDrawnMessage,
  type ShaderUnDrawn,
} from '../../shaders/fault/shaderRefusal.js';
import { compileSpatial } from '../../shaders/spatial/compileSpatial.js';
import { isEmulatedPoints } from './pointSurface.js';
import { withGodotSurface } from './godotSurfaceWrite.js';
import { followWithAddedPasses } from '../../shaders/spatial/compatibility/addedPassDraw.js';
import {
  beforeEachDraw,
  specialiseSpatial,
  writeSpatialBindings,
  type SpatialDraw,
  type SpatialScene,
} from '../../shaders/spatial/spatialBindings.js';
import {
  disposeSpatial,
  type SpatialOptions,
  type TranspiledSpatial,
} from '../../shaders/spatial/transpileSpatial.js';
import type { ShaderSampler } from '../../shaders/uniforms/shaderSamplers.js';
import type { SurfaceShader } from './surfaceShader.js';
import { warnOnce } from '../../utils/warnOnce.js';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime.js';
import { renderTargetSize } from '../renderTargetSize.js';
import { renderedEnvironmentFog } from '../fog/fogFrame.js';
import { renderedSuns, sceneSuns } from '../surfaceLight/surfaceLight.js';
import { scenePositionalLights } from '../surfaceLight/positionalSurfaceLights.js';
import {
  positionalShadowAtlasColour,
  positionalShadowAtlasDepth,
} from '../positionalShadow/shadowAtlasTarget.js';
import { pairedLightsOf, type PositionalLight } from '../../shaders/spatial/positionalLights.js';
import type { PairedLights } from '../../shaders/spatial/packedSpecialisation.js';
import {
  directionalShadowAtlasColour,
  directionalShadowAtlasDepth,
} from '../directionalShadow/shadowAtlas.js';
import { hasDirectionalSoftShadowAngle } from '../../shaders/spatial/directionalLights.js';
import { sceneAmbientLight } from '../surfaceLight/sceneAmbientLight.js';
import { hasEnvironmentOn } from '../environment/sceneEnvironment.js';
import { sceneSkyLight, unmixedAmbientLight } from '../surfaceLight/sceneSkyLight.js';
import { EMISSION_EXPOSURE } from '../exposure/emissionExposure.js';
import { visualLayersOf } from '../visualLayers.js';
import { drawnLocalBox } from '../bounds.js';
import { releasedOnUnmount } from '../sharedTexture.js';
import { dfgTexture } from '../../shaders/spatial/dfgTexture.js';
import { unboundShadowAtlasColour } from '../../shaders/spatial/shadowAtlasDepth.js';
import { GLOBAL_SHADER_UNIFORMS_RELEASE } from '../../shaders/uniforms/globalShaderUniforms.js';
import { recordCastsShadow } from '../materials/recordedOnMaterial.js';
import type { RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import type { ShaderQuality } from '../../shaders/spatial/packedSpecialisation.js';
import { NO_GI } from '../../shaders/spatial/lightmaps.js';
import type { ScreenSpaceEffects } from '../../shaders/spatial/screenSpaceEffects.js';
import { shownScreenSpaceEffects } from '../screenSpaceEffects/shownEffects.js';
import { sceneShownDecals } from '../decal/useSceneDecals.js';
import { lightProjectorAtlasView } from '../../nodes/3d/decal/decalAtlas.js';
import type { TextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { drawnGiOf } from '../lightmap/drawnGi.js';
import { lightmapsOf } from '../lightmap/sceneLightmaps.js';

export { setParameterValues } from '../../shaders/uniforms/materialParameters.js';
export { surfaceShaderOf } from './surfaceShader.js';
export { nodeInstanceUniformsOf } from '../../shaders/uniforms/nodeInstanceUniforms.js';
export { globalParametersOf } from '../../shaders/uniforms/projectGlobals.js';
export { drawPoints } from './pointSurface.js';
export { withGodotSurface } from './godotSurfaceWrite.js';

/** A spatial shader transpiled for one surface, or why the surface draws Godot's default one instead. */
export type SpatialSurface =
  | { readonly spatial: TranspiledSpatial; readonly samplers: Readonly<Record<string, ShaderSampler>> }
  | { readonly refusal: string };

/** The options of a transpile, and the project settings each draw's scene reads. */
export interface SurfaceOptions extends SpatialOptions {
  readonly roughnessLimiter: RoughnessLimiter;
  readonly quality: ShaderQuality;
  /** `rendering/textures/light_projectors/filter`. */
  readonly projectorFilter: TextureFilterState;
}

/** The material of `shader` for a surface `gl` draws, which writes the scene of each draw's camera. */
export function spatialSurfaceOf(
  gl: THREE.WebGLRenderer,
  shader: SurfaceShader,
  { roughnessLimiter, quality, projectorFilter, ...options }: SurfaceOptions
): SpatialSurface {
  const compile = compileSpatial(shader.code, {
    ...options,
    file: shader.file,
    instanceLayers: visualLayersOf,
    instanceGi: ({ scene, material }) => drawnGiOf(scene, material)?.gi ?? NO_GI,
    storedDepthRead: decideStoredDepthRead(gl),
  });
  if (!('spatial' in compile)) return { refusal: refusalOf(shader, compile) };
  const { spatial } = compile;
  recordCastsShadow(spatial.material, spatial.castsShadow);
  releasedOnUnmount(dfgTexture());
  releasedOnUnmount(unboundShadowAtlasColour());
  releasedOnUnmount(GLOBAL_SHADER_UNIFORMS_RELEASE);
  // Written by each colour draw, so a program built between draws keeps the last one's soft shadows.
  let drawsSoftShadows = false;
  let usesLightmap = false;
  let screenSpaceEffects: ScreenSpaceEffects | undefined;
  let pairedLights: PairedLights | undefined;
  const specialise = () =>
    specialiseSpatial(spatial, {
      fog: renderedEnvironmentFog(),
      drawsDirectionalSoftShadows: drawsSoftShadows,
      directionalLights: renderedSuns(),
      sky: sceneSkyLight(),
      quality,
      usesLightmap,
      screenSpaceEffects,
      pairedLights,
    });
  spatial.material.onBeforeProgram = specialise;
  if (spatial.addedPassMaterial) spatial.addedPassMaterial.onBeforeProgram = specialise;
  try {
    beforeEachDraw(spatial, (drawn) => {
      prepareDrawnSurface(drawn.object);
      const isSurfaceDraw = drawn.material === spatial.material;
      const drawsColour = isSurfaceDraw || drawn.material === spatial.addedPassMaterial;
      const scene = { ...sceneOf(gl, drawn, roughnessLimiter, projectorFilter), drawsColour };
      writeSpatialBindings(spatial, scene);
      // A shadow or depth draw runs before the frame's fog, and folds none: only the colour draw picks it.
      if (!isSurfaceDraw) return;
      drawsSoftShadows = hasDirectionalSoftShadowAngle(scene.directionalLights);
      usesLightmap = scene.drawsLightmap === true;
      ({ screenSpaceEffects } = scene);
      pairedLights = pairedLightsOfObject(scene.positionalLights ?? [], drawn.object);
      specialise();
      followWithAddedPasses(drawn.object, spatial);
    });
  } catch (failure) {
    disposeSpatial(spatial);
    return { refusal: refusalOf(shader, { failure }) };
  }
  for (const error of spatial.printedErrors) warnOnce(shader, error, `[material] ${error}`);
  spatial.material.onTranslatorFault = (fault) =>
    warnOnce(
      shader,
      'translator fault',
      `[material] The previewer failed to draw ${spatialShaderName(shader.generatedFor)}: ${fault.message}`
    );
  return compile;
}

/** The attributes of the surface `object` draws. Emulated points refresh before the render list. */
function prepareDrawnSurface(object: THREE.Object3D): void {
  if (isEmulatedPoints(object)) return;
  const geometry = (object as Partial<THREE.Mesh>).geometry;
  if (geometry) withGodotSurface(geometry);
}

export { disposeSpatial };

/** The material and its next pass: each takes the instance's GI (render_forward_clustered.cpp:983-1019). */
export function drawnMaterialsOf({ material, addedPassMaterial }: TranspiledSpatial): THREE.Material[] {
  return addedPassMaterial ? [material, addedPassMaterial] : [material];
}

/** Scratch for the clear colour, ambient light and target size of one draw, overwritten by the next. */
const clearColor = new THREE.Color();
const ambientLight = new THREE.Color();
const targetSize = new THREE.Vector2();

/** What the colour pass reads from the frame `gl` draws for `drawn`. */
function sceneOf(
  gl: THREE.WebGLRenderer,
  { camera, scene, renderId, material }: SpatialDraw,
  roughnessLimiter: RoughnessLimiter,
  projectorFilter: TextureFilterState
): Omit<SpatialScene, 'drawsColour'> {
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  const sky = sceneSkyLight();
  const sceneAmbient = sceneAmbientLight(scene, gl.getClearColor(clearColor), renderId);
  const directionalLights = sceneSuns(scene);
  const backBuffers = sceneBackBuffers(scene);
  const drawnGi = drawnGiOf(scene, material);
  const lightmaps = lightmapsOf(scene);
  const positionalLights = scenePositionalLights(scene);
  return {
    camera: camera as SpatialScene['camera'],
    width,
    height,
    time: canvasShaderTime(gl).time,
    ambientLight: unmixedAmbientLight(sceneAmbient, sky, ambientLight),
    hasEnvironment: hasEnvironmentOn(scene),
    ...(sky && { sky }),
    emissiveExposure: EMISSION_EXPOSURE[0]!,
    fog: renderedEnvironmentFog(),
    directionalLights,
    // The atlas holds GPU memory only while a shadow draws into it.
    ...(directionalLights.some(({ shadow }) => shadow) && {
      directionalShadowAtlas: {
        depth: directionalShadowAtlasDepth(),
        colour: directionalShadowAtlasColour(),
      },
    }),
    positionalLights,
    ...(positionalLights.some(({ shadow }) => shadow) && {
      positionalShadowAtlas: {
        depth: positionalShadowAtlasDepth(),
        colour: positionalShadowAtlasColour(),
      },
    }),
    roughnessLimiter,
    ...(backBuffers && { backBuffers }),
    reflectionProbes: sceneReflectionProbes(scene),
    decals: sceneShownDecals(scene),
    ...(positionalLights.some(({ projectorRect }) => projectorRect) && {
      lightProjectorAtlas: lightProjectorAtlasView(projectorFilter),
    }),
    screenSpaceEffects: shownScreenSpaceEffects(),
    lightmaps: lightmaps.shown,
    lightmapCaptures: lightmaps.captures.words,
    drawsLightmap: drawnGi !== null,
    ...(drawnGi?.textures && { drawnLightmap: drawnGi.textures }),
  };
}

/** Scratch for the world box of one draw's object, overwritten by the next. */
const worldBox = new THREE.Box3();

/** Meets every light's box: a draw of instances without a known box pairs as a MultiMesh with no AABB. */
const EVERYWHERE = new THREE.Box3(
  new THREE.Vector3(-Infinity, -Infinity, -Infinity),
  new THREE.Vector3(Infinity, Infinity, Infinity)
);

/** The lights the instance `object` pairs with, by the world box of all it draws and its render layers. */
function pairedLightsOfObject(lights: readonly PositionalLight[], object: THREE.Object3D): PairedLights {
  if (!(object as Partial<THREE.Mesh>).geometry) return pairedLightsOf(lights, worldBox.makeEmpty(), 0);
  const box = drawnLocalBox(object);
  const drawn = box ? worldBox.copy(box).applyMatrix4(object.matrixWorld) : EVERYWHERE;
  return pairedLightsOf(lights, drawn, visualLayersOf(object));
}

/** The warning for a surface that draws its fallback, named for the kind of its source. */
function refusalOf({ generatedFor }: SurfaceShader, compile: ShaderUnDrawn): string {
  const message = generatedFor
    ? generatedUnDrawnMessage(compile, generatedFor)
    : unDrawnMessage(compile, 'spatial', '3D surface');
  return `[material] ${message}`;
}
