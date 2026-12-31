import { perObject } from '@textscene/utils/perObject';
import { scenePassesOf, type ScenePass } from '../../shaders/pipeline/scenePass.js';
import { spatialPassOf } from '../../shaders/spatial/spatialPass.js';
import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { sceneBackBuffers } from '../backBuffers/sceneBackBufferPasses.js';
import {
  sceneHoldsReflectionProbes,
  sceneProbeCount,
  sceneReflectionProbes,
} from '../reflectionProbe/useSceneProbes.js';
import { type SpatialDraw, type SpatialScene } from '../../shaders/spatial/spatialBindings.js';
import { type TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { sceneOfDraw, type DrawnScene } from '../../shaders/spatial/drawnScene.js';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime.js';
import { renderTargetSize } from '../renderTargetSize.js';
import { renderedEnvironmentFog, renderedVolumetricFog } from '../fog/fogFrame.js';
import { sceneHoldsAtMostOneSun, sceneSuns } from '../surfaceLight/surfaceLight.js';
import {
  sceneFitsClusterMasks,
  sceneHeldLights,
  sceneLightPairs,
  scenePositionalLights,
} from '../surfaceLight/positionalSurfaceLights.js';
import { shownAreaLightTextures } from '../areaLight/areaLightTextures.js';
import {
  positionalShadowAtlasColour,
  positionalShadowAtlasDepth,
} from '../../shaders/shadows/positional/shadowAtlasTarget.js';
import type { ShaderQuality } from '../../shaders/spatial/packedSpecialisation.js';
import {
  directionalShadowAtlasColour,
  directionalShadowAtlasDepth,
} from '../../shaders/shadows/directional/shadowAtlas.js';
import { sceneAmbientLight } from '../surfaceLight/sceneAmbientLight.js';
import { hasEnvironmentOn } from '../environment/sceneEnvironment.js';
import { sceneSkyLight, unmixedAmbientLight } from '../surfaceLight/sceneSkyLight.js';
import { EMISSION_EXPOSURE } from '../exposure/emissionExposure.js';
import type { RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import { emptyScene } from '../debugDraw/emptiedScene.js';
import { renderedDebugDraw } from '../debugDraw/renderedDebugDraw.js';
import { shownScreenSpaceEffects } from '../screenSpaceEffects/shownEffects.js';
import { sceneDecalCount, sceneShownDecals } from '../decal/useSceneDecals.js';
import { lightProjectorAtlasView } from '../../nodes/3d/decal/decalAtlas.js';
import type { TextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { lightmapsOf } from '../lightmap/sceneLightmaps.js';
import { countSpatialSceneRead } from '../frameProfile/frameProfile.js';

export interface SceneSource {
  readonly gl: THREE.WebGLRenderer;
  readonly spatial: TranspiledSpatial;
  readonly roughnessLimiter: RoughnessLimiter;
  readonly quality: ShaderQuality;
  readonly projectorFilter: TextureFilterState;
}

/** Scratch for a read of the scene. The ambient colour stays with its pass through a nested render. */
const targetSize = new THREE.Vector2();
const ambientOf = perObject((_slot: object) => new THREE.Color());
const NO_SUNS: SpatialScene['directionalLights'] = [];

/** True when a light of `lights` has a shadow. */
function hasShadow(lights: readonly { readonly shadow?: unknown }[]): boolean {
  for (let index = 0; index < lights.length; index++) if (lights[index]!.shadow) return true;
  return false;
}

interface PassView {
  scene?: DrawnScene;
  projectorFilter?: TextureFilterState;
}

const viewOf = perObject((_pass: ScenePass): PassView => ({}));

/** An edit can replace a surface while another still has the previous project settings. @perFrame */
function sameSettings(view: PassView, state: SceneSource): boolean {
  const limiter = view.scene?.roughnessLimiter;
  const quality = view.scene?.quality;
  return (
    limiter?.isEnabled === state.roughnessLimiter.isEnabled &&
    limiter.amount === state.roughnessLimiter.amount &&
    limiter.limit === state.roughnessLimiter.limit &&
    quality?.directionalShadows === state.quality.directionalShadows &&
    quality?.positionalShadows === state.quality.positionalShadows &&
    view.projectorFilter === state.projectorFilter
  );
}

/** The program key and the draw share the same camera, environment and lights. @perFrame */
export function sceneForPass(frame: NodeFrame, state: SceneSource, draw: SpatialDraw): DrawnScene {
  let pass = spatialPassOf(frame, state.spatial);
  if (!pass) return collectScene(state, draw, null);
  let view = viewOf(pass);
  if (view.scene && !sameSettings(view, state)) {
    pass = scenePassesOf(frame).current()!.alternate(state, matchesSettings);
    view = viewOf(pass);
  }
  if (!view.scene) {
    view.scene = collectScene(state, draw, pass);
    view.projectorFilter = state.projectorFilter;
  }
  return view.scene;
}

/** @perFrame */
function matchesSettings(pass: ScenePass, state: SceneSource): boolean {
  return sameSettings(viewOf(pass), state);
}

/** The inputs of a camera pass, shared by its translated materials. @perFrame */
function collectScene(state: SceneSource, draw: SpatialDraw, pass: ScenePass | null): DrawnScene {
  const { gl, spatial, roughnessLimiter, quality } = state;
  countSpatialSceneRead(gl);
  const { camera, scene } = draw;
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  const sky = sceneSkyLight();
  const ambient = sceneAmbientLight(scene, gl.getClearColor(ambientOf(pass?.slot ?? camera)));
  const drawn: DrawnScene = {
    shareWithinPass: true,
    camera: camera as SpatialScene['camera'],
    width,
    height,
    time: canvasShaderTime(gl).time,
    ambientLight: unmixedAmbientLight(ambient, sky, ambient),
    hasEnvironment: hasEnvironmentOn(scene),
    emissiveExposure: EMISSION_EXPOSURE[0]!,
    fog: renderedEnvironmentFog(),
    volumetricFog: renderedVolumetricFog(),
    directionalLights: NO_SUNS,
    roughnessLimiter,
    quality,
    sky,
    backBuffers: sceneBackBuffers(scene),
  };
  sceneOfDraw(spatial, drawn, draw);
  // A caster must not place the colour view's positional lights before the atlas has all its slots.
  if (drawn.drawsColour) collectColour(drawn, state, scene);
  emptyScene(drawn, renderedDebugDraw().sceneLists);
  return drawn;
}

/** @perFrame */
function collectColour(drawn: DrawnScene, { gl, projectorFilter }: SceneSource, scene: THREE.Scene): void {
  const directionalLights = sceneSuns(scene);
  const lightmaps = lightmapsOf(scene);
  drawn.positionalLights = scenePositionalLights(scene, gl);
  const pairs = sceneLightPairs(scene);
  const decalCount = sceneDecalCount(scene);
  drawn.directionalLights = directionalLights;
  drawn.holdsAtMostOneSun = sceneHoldsAtMostOneSun(scene);
  drawn.heldLights = sceneHeldLights(scene);
  drawn.fitsClusterMasks = sceneFitsClusterMasks(scene, decalCount, sceneProbeCount(scene));
  drawn.reflectionProbes = sceneReflectionProbes(scene);
  drawn.decals = sceneShownDecals(scene);
  drawn.holdsDecals = decalCount > 0;
  drawn.holdsReflectionProbes = sceneHoldsReflectionProbes(scene);
  drawn.screenSpaceEffects = shownScreenSpaceEffects();
  drawn.lightmaps = lightmaps.shown;
  drawn.lightmapCaptures = lightmaps.captures.words;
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
  if (pairs.hasProjector) drawn.lightProjectorAtlas = lightProjectorAtlasView(projectorFilter);
  const areaLightTextures = pairs.hasAreaLight && shownAreaLightTextures(gl);
  if (areaLightTextures) drawn.areaLightTextures = areaLightTextures;
}
