import { instanceFadeOf } from '../materials/instanceFade';
import { multiMeshRowsOf } from '../materials/multiMeshRows.js';
import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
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
import { replacementShaderOf } from '../debugDraw/replacementShaders.js';
import {
  setDebugReplacements,
  type BuiltReplacement,
  type DebugReplacement,
} from '../../shaders/pipeline/debugSurfaces.js';
import { warnOnce } from '../../utils/warnOnce.js';
import { renderedEnvironmentFog, renderedVolumetricFog } from '../fog/fogFrame.js';
import { renderedSuns } from '../surfaceLight/surfaceLight.js';
import {
  sceneLightPairs,
  sceneLightsBefore,
  sortLightPairs,
} from '../surfaceLight/positionalSurfaceLights.js';
import type {
  EverySpecialisedField,
  PairedLights,
  ShaderQuality,
} from '../../shaders/spatial/packedSpecialisation.js';
import { precompileRenderOf } from '../../shaders/spatial/textureUnitFit.js';
import { hasDirectionalSoftShadowAngle } from '../../shaders/spatial/directionalLights.js';
import { sceneSkyLight } from '../surfaceLight/sceneSkyLight.js';
import { visualLayersOf } from '../visualLayers.js';
import { drawnWorldBox } from '../bounds.js';
import { releasedOnUnmount } from '../sharedTexture.js';
import { dfgTexture } from '../../shaders/spatial/dfgTexture.js';
import { unboundShadowAtlasColour } from '../../shaders/spatial/shadowAtlasDepth.js';
import { GLOBAL_SHADER_UNIFORMS_RELEASE } from '../../shaders/uniforms/globalShaderUniforms.js';
import type { RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import { NO_GI } from '../../shaders/spatial/lightmaps.js';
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
import { sceneForPass, type SceneSource } from './surfaceScene.js';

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

interface SurfaceDrawState extends SceneSource {
  readonly pairedObject: DrawnObject;
}

/**
 * The material and draw hooks for a surface that uses `shader` on `gl`.
 * @notPerFrame a surface compiles once for each shader text
 */
export function spatialSurfaceOf(
  gl: THREE.WebGLRenderer,
  shader: SurfaceShader,
  options: SurfaceOptions
): SpatialSurface {
  const surface = compiledSurfaceOf(gl, shader, options);
  // A point keeps its own draw: the replacement's shader makes none.
  if ('spatial' in surface && !surface.spatial.pointDraw) {
    const { material } = surface.spatial;
    setDebugReplacements(
      material,
      (replacement) =>
        debugReplacementOf(gl, replacement, {
          ...options,
          isFaded: options.isFaded || material.transparent,
          isReplacement: true,
        }) ?? { material, dispose: () => {} }
    );
  }
  return surface;
}

/**
 * What a debug mode draws in place of a surface built with `options`, or null where its shader fails.
 * @notPerFrame a surface builds each replacement once
 */
function debugReplacementOf(
  gl: THREE.WebGLRenderer,
  replacement: DebugReplacement,
  options: SurfaceOptions
): BuiltReplacement | null {
  const shader = replacementShaderOf(replacement, options.renderingMethod);
  const surface = compiledSurfaceOf(gl, shader, options);
  if ('refusal' in surface) {
    warnOnce(shader, 'refusal', surface.refusal);
    return null;
  }
  const { spatial } = surface;
  return { material: spatial.material, dispose: () => disposeSpatial(spatial) };
}

/** @notPerFrame a surface compiles once for each shader text */
function compiledSurfaceOf(
  gl: THREE.WebGLRenderer,
  shader: SurfaceShader,
  { roughnessLimiter, quality, projectorFilter, ...options }: SurfaceOptions
): SpatialSurface {
  const compile = compileSpatial(
    shader.code,
    {
      ...options,
      file: shader.file,
      instanceLayers: visualLayersOf,
      instanceFade: instanceFadeOf,
      multiMeshRows: drawnRowsOf,
      instanceGi: (draw) => drawnGiOf(draw)?.gi ?? NO_GI,
      storedDepthRead: decideStoredDepthRead(gl),
    },
    shader.depthVertex
  );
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
    pairedObject: new DrawnObject(),
  };
  warnOnEachFit(shader, spatial);
  setRepeatMaterial(spatial.material, repeatOf(spatial));
  try {
    // The previewer knows the cluster layout when three keys the first program.
    spatial.material.onBeforeProgram = (draw) => specialiseKeyedDraw(draw, state);
    spatial.drawHooks.add((frame) => drawSurface(frame, state));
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
function surfaceRenderOf(
  state: SurfaceDrawState,
  drawn?: SpatialDraw,
  scene?: SpatialScene
): EverySpecialisedField {
  const directionalLights = scene?.directionalLights ?? renderedSuns();
  return {
    fog: scene ? scene.fog : renderedEnvironmentFog(),
    volumetricFog: scene ? scene.volumetricFog : renderedVolumetricFog(),
    drawsDirectionalSoftShadows: hasDirectionalSoftShadowAngle(directionalLights),
    directionalLights,
    holdsAtMostOneSun: scene?.holdsAtMostOneSun,
    sky: scene ? scene.sky : sceneSkyLight(),
    quality: state.quality,
    usesLightmap: scene?.drawsLightmap === true,
    screenSpaceEffects: scene?.screenSpaceEffects,
    pairedLights: drawn && pairedLightsOfObject(sceneLightPairs(drawn.scene), drawn.object),
    drawsAreaLights: scene?.areaLightTextures !== undefined,
    holdsDecals: scene?.holdsDecals === true,
    holdsReflectionProbes: scene?.holdsReflectionProbes === true,
    heldLights: scene?.heldLights,
  };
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
function drawSurface(frame: NodeFrame, state: SurfaceDrawState): void {
  const drawn = spatialDrawOf(frame);
  const { gl, spatial } = state;
  prepareDrawnSurface(drawn.object);
  const isSurfaceDraw = drawn.material === spatial.material;
  const scene = sceneOf(frame, state, drawn);
  writeSpatialBindings(spatial, scene);
  // A shadow or depth draw runs before the frame's fog, and folds none: only the colour draw picks it.
  if (!isSurfaceDraw) return;
  const render = surfaceRenderOf(state, drawn, scene);
  specialiseSpatial(spatial, render);
  if (scene.decals || scene.lightProjectorAtlas || scene.areaLightTextures)
    jobUploadsOf(gl)?.surface(gl, drawn, scene, spatial.textures, surfaceAtlasInputs, render.pairedLights);
  followWithAddedPasses(drawn.object, spatial);
}

/** @notPerFrame three keys a program only on a program change */
function specialiseKeyedDraw(frame: NodeFrame | null, state: SurfaceDrawState): void {
  // A direct key read inspects the current program. Three supplies a frame even for a precompile.
  if (!frame) return;
  const { spatial } = state;
  if (frame.material !== spatial.material || !frame.object || !frame.scene || !frame.camera) {
    specialiseCluster(spatial);
    specialiseSpatial(spatial, precompileRenderOf(spatial) ?? surfaceRenderOf(state));
    return;
  }
  const drawn = spatialDrawOf(frame);
  const scene = sceneOf(frame, state, drawn);
  specialiseCluster(spatial, scene);
  specialiseSpatial(spatial, surfaceRenderOf(state, drawn, scene));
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

/** The program key and the draw both need the object's GI and lights. @perFrame */
function sceneOf(frame: NodeFrame, state: SurfaceDrawState, draw: SpatialDraw): SpatialScene {
  const scene = sceneForPass(frame, state, draw);
  if (scene.drawsColour) {
    const gi = drawnGiOf(draw);
    scene.pairedObject = state.pairedObject.of(draw);
    scene.drawsLightmap = gi !== null;
    scene.drawnLightmap = gi?.textures;
  }
  return scene;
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
    flagsOf(object, scene, shadow) {
      const paired = pairedFlagsOfObject(sortLightPairs(scene), object) ?? 0;
      return (
        (paired & PAIRED_SOFT_SHADOWS ? REPEAT_SOFT_SHADOW : 0) |
        (paired & PAIRED_PROJECTOR ? REPEAT_PROJECTOR : 0) |
        (!shadow && drawsGi(scene, object, material) ? REPEAT_LIGHTMAP : 0)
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
