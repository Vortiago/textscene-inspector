import { instanceFadeOf } from '../materials/instanceFade';
import { multiMeshRowsOf } from '../materials/multiMeshRows.js';
import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { sceneBackBuffers } from '../backBuffers/sceneBackBufferPasses.js';
import {
  sceneHoldsReflectionProbes,
  sceneProbeCount,
  sceneReflectionProbes,
} from '../reflectionProbe/useSceneProbes.js';
import { decideStoredDepthRead } from '../directionalShadow/storedDepthRead.js';
import {
  generatedUnDrawnMessage,
  spatialShaderName,
  unDrawnMessage,
  type ShaderUnDrawn,
} from '../../shaders/fault/shaderRefusal.js';
import { compileSpatial } from '../../shaders/spatial/compileSpatial.js';
import { isEmulatedPoints } from './pointSurface.js';
import { warnOnEachFit } from './textureUnitWarning.js';
import { withGodotSurface } from './godotSurfaceWrite.js';
import { followWithAddedPasses } from '../../shaders/spatial/compatibility/addedPassDraw.js';
import {
  beforeEachDraw,
  spatialDrawOf,
  specialiseSpatial,
  writeSpatialBindings,
  type PairedObject,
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
import { sceneOfDraw, type DrawnScene } from '../../shaders/spatial/drawnScene.js';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime.js';
import { renderTargetSize } from '../renderTargetSize.js';
import { renderedEnvironmentFog, renderedVolumetricFog } from '../fog/fogFrame.js';
import { renderedSuns, sceneHoldsAtMostOneSun, sceneSuns } from '../surfaceLight/surfaceLight.js';
import {
  sceneFitsClusterMasks,
  sceneHeldLights,
  sceneLightPairs,
  sceneLightsBefore,
  scenePositionalLights,
  sortLightPairs,
} from '../surfaceLight/positionalSurfaceLights.js';
import { shownAreaLightTextures } from '../areaLight/areaLightTextures.js';
import {
  positionalShadowAtlasColour,
  positionalShadowAtlasDepth,
} from '../../shaders/shadows/positional/shadowAtlasTarget.js';
import type {
  EverySpecialisedField,
  HeldLights,
  PairedLights,
} from '../../shaders/spatial/packedSpecialisation.js';
import {
  directionalShadowAtlasColour,
  directionalShadowAtlasDepth,
} from '../../shaders/shadows/directional/shadowAtlas.js';
import { hasDirectionalSoftShadowAngle } from '../../shaders/spatial/directionalLights.js';
import { sceneAmbientLight } from '../surfaceLight/sceneAmbientLight.js';
import { hasEnvironmentOn } from '../environment/sceneEnvironment.js';
import { sceneSkyLight, unmixedAmbientLight } from '../surfaceLight/sceneSkyLight.js';
import { EMISSION_EXPOSURE } from '../exposure/emissionExposure.js';
import { visualLayersOf } from '../visualLayers.js';
import { drawnWorldBox } from '../bounds.js';
import { releasedOnUnmount } from '../sharedTexture.js';
import { dfgTexture } from '../../shaders/spatial/dfgTexture.js';
import { unboundShadowAtlasColour } from '../../shaders/spatial/shadowAtlasDepth.js';
import { GLOBAL_SHADER_UNIFORMS_RELEASE } from '../../shaders/uniforms/globalShaderUniforms.js';
import type { RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import type { ShaderQuality } from '../../shaders/spatial/packedSpecialisation.js';
import { NO_GI } from '../../shaders/spatial/lightmaps.js';
import type { ScreenSpaceEffects } from '../../shaders/spatial/screenSpaceEffects.js';
import { shownScreenSpaceEffects } from '../screenSpaceEffects/shownEffects.js';
import { sceneDecalCount, sceneShownDecals } from '../decal/useSceneDecals.js';
import { lightProjectorAtlasView } from '../../nodes/3d/decal/decalAtlas.js';
import type { TextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { drawnGiOf, drawsGi } from '../lightmap/drawnGi.js';
import {
  instanceWorldBox,
  setRepeatMaterial,
  type RepeatMaterial,
} from '../../shaders/pipeline/repeats/repeatSources.js';
import { drawnRepeatOf } from '../../shaders/pipeline/repeats/repeatedDraw.js';
import {
  REPEAT_LIGHTMAP,
  REPEAT_PROJECTOR,
  REPEAT_SOFT_SHADOW,
} from '../../shaders/pipeline/repeats/surfaceRepeat.js';
import { lightmapsOf } from '../lightmap/sceneLightmaps.js';
import { jobUploadsOf } from '../frameProfile/frameProfile.js';
import { boundSceneElements, specialiseCluster } from '../../shaders/spatial/sceneElements.js';
import { BakeMode } from '../../godot/scene/light.js';
import { MAX_CLUSTERED_ELEMENTS_DEFAULT } from '../../godot/rendering/forwardLimits.js';
import { transformBox } from '../../shaders/pipeline/transformBox.js';
import { decalExtents } from '../../shaders/spatial/decalOrder.js';
import {
  EVERYWHERE,
  lightBox,
  PAIRED_PROJECTOR,
  PAIRED_SOFT_SHADOWS,
  pairedLightsOfFlags,
  type RenderLightPairs,
} from '../../shaders/spatial/positionalLights.js';
import { texturePropertiesOf } from '../../shaders/uniforms/textureProperties.js';

export { setParameterValues } from '../../shaders/uniforms/materialParameters.js';
export { boundSamplerTextures } from '../../shaders/uniforms/samplerUniform.js';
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

/** The object of the draw under way. Its getters run only where a template pairs lights with it. */
class DrawnObject implements PairedObject {
  private draw!: SpatialDraw;

  /** @perFrame */
  of(draw: SpatialDraw): this {
    this.draw = draw;
    return this;
  }

  get box(): THREE.Box3 {
    return pairingBox(this.draw.object) ?? EVERYWHERE;
  }

  get layers(): number {
    return visualLayersOf(this.draw.object);
  }

  get lightsBefore(): number {
    return sceneLightsBefore(this.draw.scene, this.draw.object);
  }
}

/** What one surface's draws share: the render's inputs, and what its colour draw wrote for the program. */
interface SurfaceDrawState {
  readonly gl: THREE.WebGLRenderer;
  readonly spatial: TranspiledSpatial;
  readonly roughnessLimiter: RoughnessLimiter;
  readonly quality: ShaderQuality;
  readonly projectorFilter: TextureFilterState;
  /** Written by each colour draw, so a program built between draws keeps the last one's soft shadows. */
  drawsSoftShadows: boolean;
  usesLightmap: boolean;
  screenSpaceEffects: ScreenSpaceEffects | undefined;
  pairedLights: PairedLights | undefined;
  drawsAreaLights: boolean;
  holdsDecals: boolean;
  holdsReflectionProbes: boolean;
  addedPassLights: HeldLights | undefined;
  readonly pairedObject: DrawnObject;
}

/**
 * The material of `shader` for a surface `gl` draws, which writes the scene of each draw's camera.
 * @notPerFrame a surface compiles once for each shader text
 */
export function spatialSurfaceOf(
  gl: THREE.WebGLRenderer,
  shader: SurfaceShader,
  { roughnessLimiter, quality, projectorFilter, ...options }: SurfaceOptions
): SpatialSurface {
  const compile = compileSpatial(shader.code, {
    ...options,
    file: shader.file,
    instanceLayers: visualLayersOf,
    instanceFade: instanceFadeOf,
    multiMeshRows: drawnRowsOf,
    instanceGi: (draw) => drawnGiOf(draw)?.gi ?? NO_GI,
    storedDepthRead: decideStoredDepthRead(gl),
  });
  if (!('spatial' in compile)) return { refusal: refusalOf(shader, compile) };
  const { spatial } = compile;
  releasedOnUnmount(dfgTexture());
  releasedOnUnmount(unboundShadowAtlasColour());
  releasedOnUnmount(GLOBAL_SHADER_UNIFORMS_RELEASE);
  const state: SurfaceDrawState = {
    gl,
    spatial,
    roughnessLimiter,
    quality,
    projectorFilter,
    drawsSoftShadows: false,
    usesLightmap: false,
    screenSpaceEffects: undefined,
    pairedLights: undefined,
    drawsAreaLights: false,
    holdsDecals: false,
    holdsReflectionProbes: false,
    addedPassLights: undefined,
    pairedObject: new DrawnObject(),
  };
  spatial.material.onBeforeProgram = (draw) => specialiseKeyedDraw(draw, state);
  warnOnEachFit(shader, spatial);
  setRepeatMaterial(spatial.material, repeatOf(spatial));
  if (spatial.addedPassMaterial) spatial.addedPassMaterial.onBeforeProgram = () => specialiseSurface(state);
  try {
    beforeEachDraw(spatial, drawSurface, state);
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

/**
 * The MultiMesh rows `object` draws: an emulated point draws its host's instances.
 * @perFrame
 */
function drawnRowsOf(object: THREE.Object3D): THREE.DataTexture | null {
  return multiMeshRowsOf(isEmulatedPoints(object) ? object.parent! : object);
}

/** @perFrame */
function specialiseSurface(state: SurfaceDrawState, scene?: SpatialScene): void {
  const render: EverySpecialisedField = {
    fog: renderedEnvironmentFog(),
    volumetricFog: renderedVolumetricFog(),
    drawsDirectionalSoftShadows: state.drawsSoftShadows,
    directionalLights: scene?.directionalLights ?? renderedSuns(),
    holdsAtMostOneSun: scene?.holdsAtMostOneSun,
    sky: sceneSkyLight(),
    quality: state.quality,
    usesLightmap: state.usesLightmap,
    screenSpaceEffects: state.screenSpaceEffects,
    pairedLights: state.pairedLights,
    drawsAreaLights: state.drawsAreaLights,
    holdsDecals: state.holdsDecals,
    holdsReflectionProbes: state.holdsReflectionProbes,
    heldLights: scene?.heldLights ?? state.addedPassLights,
  };
  specialiseSpatial(state.spatial, render);
}

// Importing these from the optional recorder splits the surface code across extra first-paint requests.
export const surfaceAtlasInputs = {
  volume: new THREE.Box3(),
  frustum: new THREE.Frustum(),
  matrix: new THREE.Matrix4(),
  elements: boundSceneElements,
  layers: drawnLayersOf,
  bounds: drawnBoxOf,
  properties: texturePropertiesOf,
  lightBox,
  decalExtents,
  transformBox,
  staticBake: BakeMode.STATIC,
  lightLimit: MAX_CLUSTERED_ELEMENTS_DEFAULT,
};

/**
 * Writes the scene of one draw of the surface, and picks the colour draw's program.
 * @perFrame
 */
function drawSurface(drawn: SpatialDraw, state: SurfaceDrawState): void {
  const { spatial } = state;
  prepareDrawnSurface(drawn.object);
  const isSurfaceDraw = drawn.material === spatial.material;
  const scene = sceneOf(state, drawn);
  writeSpatialBindings(spatial, scene);
  // A shadow or depth draw runs before the frame's fog, and folds none: only the colour draw picks it.
  if (!isSurfaceDraw) return;
  specialiseColourDraw(state, drawn, scene);
  if (scene.decals || scene.lightProjectorAtlas || scene.areaLightTextures)
    jobUploadsOf(state.gl)?.surface(
      state.gl,
      drawn,
      scene,
      spatial.textures,
      surfaceAtlasInputs,
      state.pairedLights
    );
  followWithAddedPasses(drawn.object, spatial);
}

/**
 * Folds the values of the colour draw three keys a program for. Any other draw keeps the last colour draw's.
 * @notPerFrame three keys a program only on a program change
 */
function specialiseKeyedDraw(frame: NodeFrame | null, state: SurfaceDrawState): void {
  if (frame?.material !== state.spatial.material || !frame.object) {
    specialiseCluster(state.spatial);
    return specialiseSurface(state);
  }
  const drawn = spatialDrawOf(frame);
  const scene = sceneOf(state, drawn);
  specialiseCluster(state.spatial, scene);
  specialiseColourDraw(state, drawn, scene);
}

/** @perFrame */
function specialiseColourDraw(state: SurfaceDrawState, drawn: SpatialDraw, scene: SpatialScene): void {
  state.drawsSoftShadows = hasDirectionalSoftShadowAngle(scene.directionalLights);
  state.usesLightmap = scene.drawsLightmap === true;
  state.screenSpaceEffects = scene.screenSpaceEffects;
  state.pairedLights = pairedLightsOfObject(sceneLightPairs(drawn.scene), drawn.object);
  state.drawsAreaLights = scene.areaLightTextures !== undefined;
  state.holdsDecals = scene.holdsDecals === true;
  state.holdsReflectionProbes = scene.holdsReflectionProbes === true;
  if (state.spatial.addedPassMaterial) state.addedPassLights = scene.heldLights;
  specialiseSurface(state, scene);
}

/**
 * The attributes of the surface `object` draws. Emulated points refresh before the render list.
 * @perFrame
 */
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

/** True when a light of `lights` has a shadow. */
function hasShadow(lights: readonly { readonly shadow?: unknown }[]): boolean {
  for (let index = 0; index < lights.length; index++) if (lights[index]!.shadow) return true;
  return false;
}

/**
 * What the colour pass reads from the frame `state.gl` draws for `drawn`.
 * @perFrame
 */
function sceneOf(
  { gl, roughnessLimiter, quality, projectorFilter, spatial, pairedObject }: SurfaceDrawState,
  draw: SpatialDraw
): SpatialScene {
  const { camera, scene, renderId } = draw;
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  const sky = sceneSkyLight();
  const sceneAmbient = sceneAmbientLight(scene, gl.getClearColor(clearColor), renderId);
  const directionalLights = sceneSuns(scene);
  const backBuffers = sceneBackBuffers(scene);
  const drawnGi = drawnGiOf(draw);
  const lightmaps = lightmapsOf(scene);
  const positionalLights = scenePositionalLights(scene, gl);
  const pairs = sceneLightPairs(scene);
  const decalCount = sceneDecalCount(scene);
  const drawn: DrawnScene = {
    camera: camera as SpatialScene['camera'],
    width,
    height,
    time: canvasShaderTime(gl).time,
    ambientLight: unmixedAmbientLight(sceneAmbient, sky, ambientLight),
    hasEnvironment: hasEnvironmentOn(scene),
    emissiveExposure: EMISSION_EXPOSURE[0]!,
    fog: renderedEnvironmentFog(),
    volumetricFog: renderedVolumetricFog(),
    directionalLights,
    holdsAtMostOneSun: sceneHoldsAtMostOneSun(scene),
    positionalLights,
    heldLights: sceneHeldLights(scene),
    fitsClusterMasks: sceneFitsClusterMasks(scene, decalCount, sceneProbeCount(scene)),
    pairedObject: pairedObject.of(draw),
    roughnessLimiter,
    quality,
    reflectionProbes: sceneReflectionProbes(scene),
    decals: sceneShownDecals(scene),
    holdsDecals: decalCount > 0,
    holdsReflectionProbes: sceneHoldsReflectionProbes(scene),
    screenSpaceEffects: shownScreenSpaceEffects(),
    lightmaps: lightmaps.shown,
    lightmapCaptures: lightmaps.captures.words,
    drawsLightmap: drawnGi !== null,
  };
  if (sky) drawn.sky = sky;
  // The atlas holds GPU memory only while a shadow draws into it.
  if (hasShadow(directionalLights)) {
    drawn.directionalShadowAtlas = {
      depth: directionalShadowAtlasDepth(),
      colour: directionalShadowAtlasColour(),
    };
  }
  if (pairs.hasShadow) {
    drawn.positionalShadowAtlas = {
      depth: positionalShadowAtlasDepth(),
      colour: positionalShadowAtlasColour(),
    };
  }
  if (backBuffers) drawn.backBuffers = backBuffers;
  if (pairs.hasProjector) drawn.lightProjectorAtlas = lightProjectorAtlasView(projectorFilter);
  const areaLightTextures = pairs.hasAreaLight && shownAreaLightTextures(gl);
  if (areaLightTextures) drawn.areaLightTextures = areaLightTextures;
  if (drawnGi?.textures) drawn.drawnLightmap = drawnGi.textures;
  return sceneOfDraw(spatial, drawn, draw);
}

/** Scratch for the world box of one draw's object, overwritten by the next. */
const worldBox = new THREE.Box3();

/**
 * The world box of the whole instance `object` draws a surface of, under its pose where it is skinned.
 * @perFrame
 */
function pairingBox(object: THREE.Object3D): THREE.Box3 | undefined {
  if (!(object as Partial<THREE.Mesh>).geometry) return undefined;
  // Every part of a mesh pairs by the same posed box, with the node's override and margin.
  if (instanceWorldBox(object, worldBox)) return worldBox;
  return drawnWorldBox(object, worldBox) ?? EVERYWHERE;
}

/** Scratch, written only by `drawnBoxOf`: the box of the run it reads, overwritten by the next. */
const runBox = new THREE.Box3();

/**
 * The world box of the draw `object` leads: a repeated draw's covers every member.
 * @perFrame
 */
function drawnBoxOf(object: THREE.Object3D): THREE.Box3 | undefined {
  const members = drawnRepeatOf(object);
  if (!members) return pairingBox(object);
  runBox.makeEmpty();
  for (let index = 0; index < members.length; index++) {
    const box = pairingBox(members[index]!);
    if (box === EVERYWHERE) return EVERYWHERE;
    if (box) runBox.union(box);
  }
  return runBox;
}

/**
 * The visual layers of the draw `object` leads: a repeated draw's join every member's.
 * @perFrame
 */
function drawnLayersOf(object: THREE.Object3D): number {
  const members = drawnRepeatOf(object);
  if (!members) return visualLayersOf(object);
  let layers = 0;
  for (let index = 0; index < members.length; index++) layers |= visualLayersOf(members[index]!);
  return layers;
}

/**
 * The lights the instance `object` pairs with, by the world box of all it draws and its render layers.
 * @perFrame
 */
function pairedLightsOfObject(pairs: RenderLightPairs, object: THREE.Object3D): PairedLights | undefined {
  const flags = pairedFlagsOfObject(pairs, object);
  return flags === undefined ? undefined : pairedLightsOfFlags(flags);
}

/**
 * The lights `object` pairs with in the bits of `PAIRED_SOFT_SHADOWS` and `PAIRED_PROJECTOR`, or none.
 * @perFrame
 */
function pairedFlagsOfObject(pairs: RenderLightPairs, object: THREE.Object3D): number | undefined {
  const layers = visualLayersOf(object);
  if (!pairs.hasLayer(layers)) return undefined;
  const drawn = pairingBox(object);
  return drawn && pairs.flagsForBox(drawn, layers);
}

/** How many instances one draw of `spatial` holds, and the program bits Godot keys its sort on. */
function repeatOf({ material, uniformBlocks, repeats }: TranspiledSpatial): RepeatMaterial {
  const instances = repeats ? uniformBlocks.get('instances') : undefined;
  return {
    capacity: instances ? instances.node.slots / instances.node.rowSlots : 1,
    /** @perFrame */
    flagsOf(object, scene) {
      const paired = pairedFlagsOfObject(sortLightPairs(scene), object) ?? 0;
      return (
        (paired & PAIRED_SOFT_SHADOWS ? REPEAT_SOFT_SHADOW : 0) |
        (paired & PAIRED_PROJECTOR ? REPEAT_PROJECTOR : 0) |
        (drawsGi(scene, object, material) ? REPEAT_LIGHTMAP : 0)
      );
    },
  };
}

/** The warning for a surface that draws its fallback, named for the kind of its source. */
function refusalOf({ generatedFor }: SurfaceShader, compile: ShaderUnDrawn): string {
  const message = generatedFor
    ? generatedUnDrawnMessage(compile, generatedFor)
    : unDrawnMessage(compile, 'spatial', '3D surface');
  return `[material] ${message}`;
}
