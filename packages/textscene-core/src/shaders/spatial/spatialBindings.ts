import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { bindAreaLightTextures, specialiseAreaLights, type AreaLightTextures } from './areaLights.js';
import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { NodeFrame } from 'three/webgpu';
import { writeScenePass } from './spatialPass.js';
import type { SceneTargets, SceneWriters, SceneWrite } from './spatialTemplate.js';
import { spatialFrameOf, type SpatialFrame } from './spatialFrame.js';
import { matrixResult } from '../pipeline/matrixResult.js';
import type { TranspiledSpatial } from './transpileSpatial.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import type { EnvironmentFog } from '../pipeline/environmentFog.js';
import { bindVolumetricFog, FOG_BINDINGS, VOLUMETRIC_FOG_BINDINGS } from './fogBindings.js';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
import {
  PACKED_SPECIALISATIONS,
  type HeldLights,
  type ShaderQuality,
  type SpecialisedRender,
} from './packedSpecialisation.js';
import { SceneDataFlag } from '../../godot/rendering/sceneDataFlags.js';
import {
  DEPTH_PREPASS_OPAQUE_THRESHOLD,
  SHADOW_PASS_OPAQUE_THRESHOLD,
} from '../../godot/rendering/opaquePrepass.js';
import { casterCameraNow, type ShadowCast } from '../pipeline/shadowCasters.js';
import { EFFECT_SPECIALISATIONS } from './effectSpecialisations.js';
import {
  bindScreenSpaceBuffers,
  SCREEN_SPACE_BINDINGS,
  type ScreenSpaceEffects,
} from './screenSpaceEffects.js';
import {
  DIRECTIONAL_LIGHT_BINDINGS,
  DIRECTIONAL_SHADOW_SCENE_BINDINGS,
  bindDirectionalShadowAtlas,
  type DirectionalLight,
  type DirectionalShadowAtlasTextures,
} from './directionalLights.js';
import { GODOT_ROUGHNESS_LIMITER, type RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import { bindSkyLayers, SCENE_SKY_BINDINGS, skyFlagsOf, type SceneSky } from './sceneSky.js';
import { SCENE_DATA } from './sceneDataBlock.js';
import { backBufferHintsOf, type LiveTexture } from '../uniforms/backBuffer.js';
import type { BackBufferHint } from '../language/shaderTree.js';
import type { ShownDecals } from './decals.js';
import type { LightmapSource, LightmapTextures } from './lightmaps.js';
import { REFLECTION_SCENE_BINDINGS, type ReflectionProbes } from './reflectionProbes.js';
import { bindSceneElements } from './sceneElements.js';
import { CLUSTER_LAYOUT, ClusterLayout } from '../template/clusterTemplate.js';
import { dropNextFeatures, dropsToRestore, fittedRenderOf } from './textureUnitFit.js';
import type { PositionalLight } from './positionalLights.js';
import {
  bindPositionalShadowAtlas,
  POSITIONAL_SHADOW_SCENE_BINDINGS,
  type PositionalShadowAtlasTextures,
} from './positionalShadows.js';
import { cameraVisibleLayersOf } from '../shadows/shadowPassHooks.js';

/** What decides which lights light an object in Compatibility. Read in a lit colour draw alone. */
export interface PairedObject {
  /** The world box of its whole instance. */
  readonly box: THREE.Box3;
  readonly layers: number;
  /** How many of `positionalLights` precede it in the scene. */
  readonly lightsBefore: number;
}

/** What the colour pass reads from a frame. */
export interface SpatialScene {
  /** Reuse camera, lighting and fog in a pass. By default each draw reads them again. */
  readonly shareWithinPass?: boolean;
  readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** The size of the viewport in pixels. */
  readonly width: number;
  readonly height: number;
  /** The shader time in seconds, `TIME`. */
  readonly time: number;
  /** `ambient_light_color_energy.rgb`, linear: the clear colour with no Environment. */
  readonly ambientLight: THREE.Color;
  /** Whether an Environment draws the frame. */
  readonly hasEnvironment: boolean;
  /** The sky the Environment lights surfaces with, or nothing with no sky. */
  readonly sky?: SceneSky;
  /** The camera attributes' exposure factor, 1 with none (`render_scene_data_rd.cpp:239, 254`). */
  readonly emissiveExposure: number;
  /** The environment's fog, or nothing when it is off. */
  readonly fog?: EnvironmentFog;
  /** The volume the frame's fog pass integrated, or nothing while it draws none. */
  readonly volumetricFog?: SkyVolumetricFog;
  /** The directional lights that light surfaces, the ones Godot's cull draws. */
  readonly directionalLights: readonly DirectionalLight[];
  /** Include hidden suns. Leave this unset when the scene's light list is incomplete. */
  readonly holdsAtMostOneSun?: boolean;
  /** The atlas every `splitMatrix` maps to, left out when no light has a shadow. */
  readonly directionalShadowAtlas?: DirectionalShadowAtlasTextures;
  /** The project's screen-space roughness limiter, Godot's defaults when left out. */
  readonly roughnessLimiter?: RoughnessLimiter;
  /** The project's shader quality, Godot's defaults when left out. */
  readonly quality?: ShaderQuality;
  /** The buffers the frame has copied for its alpha pass, none when left out. */
  readonly backBuffers?: BackBufferTextures;
  /** The omni, spot and area lights the render shows, a new array for each render, none when left out. */
  readonly positionalLights?: readonly PositionalLight[];
  /** The omni and spot lights the scene holds, including hidden lights. Both types when left out. */
  readonly heldLights?: HeldLights;
  /** Every held list, including hidden elements, fits 32 bits and the scene holds no area lights. */
  readonly fitsClusterMasks?: boolean;
  /** The drawn object, for Compatibility's light pairing. One on layer 1 with no bounds when left out. */
  readonly pairedObject?: PairedObject;
  /** The textures the area lights read, left out when the render shows no area light. */
  readonly areaLightTextures?: AreaLightTextures;
  /** The atlas every positional shadow's slot lies in, left out when no light has a shadow. */
  readonly positionalShadowAtlas?: PositionalShadowAtlasTextures;
  /** The reflection probes the render shows, none when left out. */
  readonly reflectionProbes?: ReflectionProbes;
  /** The decals the render shows, none when left out. */
  readonly decals?: ShownDecals;
  /** Whether the scene holds a decal, shown in this render or not. */
  readonly holdsDecals?: boolean;
  /** Whether the scene holds a visible reflection probe, shown in this render or not. */
  readonly holdsReflectionProbes?: boolean;
  /** The sRGB decal atlas with the light projector filter, for a render whose lights project a texture. */
  readonly lightProjectorAtlas?: THREE.Texture;
  /** The LightmapGIs the render draws, a new array for each render, none when left out. */
  readonly lightmaps?: readonly LightmapSource[];
  /** What the render shows of its screen-space passes, none when left out. */
  readonly screenSpaceEffects?: ScreenSpaceEffects;
  /** `lightmap_captures`: each captured instance's SH, a new array when any changes, none when left out. */
  readonly lightmapCaptures?: Uint32Array;
  /** Godot's `uses_lightmap` (`render_forward_clustered.cpp:1149`). */
  readonly drawsLightmap?: boolean;
  /** The textures of the draw's lightmap, none for a draw no lightmap lights. */
  readonly drawnLightmap?: LightmapTextures;
  /** False for a shadow or depth draw, which reads no scene element. */
  readonly drawsColour?: boolean;
  /** The cast of a shadow draw, left out for any other draw. */
  readonly shadowCast?: ShadowCast;
  /** A shadow draw's rectangle in texels, its viewport (`render_forward_clustered.cpp:2784`). */
  readonly shadowViewport?: THREE.Vector2;
  /** A shadow draw's render target in texels, its screen (`:2782`); `width` and `height` when left out. */
  readonly shadowScreen?: THREE.Vector2;
  /** The camera of the view a shadow draw serves (`:2773`); `camera` when left out. */
  readonly mainCamera?: THREE.Camera;
}

/** The back buffers of a frame: each null while the frame holds none, as Godot binds its default then. */
export interface BufferTextures {
  readonly color: THREE.Texture | null;
  readonly depth: THREE.Texture | null;
  readonly normalRoughness: THREE.Texture | null;
}

/** A frame's back buffers, and what their clamped anisotropic reads bind: the buffers when left out. */
export interface BackBufferTextures extends BufferTextures {
  readonly liveNormalRoughness?: LiveTexture;
  readonly clamped?: Readonly<Record<keyof BufferTextures, LiveTexture>>;
}

const NO_BACK_BUFFERS: BackBufferTextures = { color: null, depth: null, normalRoughness: null };

/** The texture each hint reads (`render_forward_clustered.cpp:3493-3523`). */
const BACK_BUFFER_OF: Readonly<Record<BackBufferHint, keyof BufferTextures>> = {
  hint_screen_texture: 'color',
  hint_depth_texture: 'depth',
  hint_normal_roughness_texture: 'normalRoughness',
};

/**
 * Binds each back buffer uniform of `spatial` to the frame's copy, or Godot's default for none.
 * @perFrame
 */
export function bindBackBuffers(
  spatial: TranspiledSpatial,
  buffers: BackBufferTextures = NO_BACK_BUFFERS,
  bind: BindTexture = bindTexture
): void {
  const hints = backBufferHintsOf(spatial.parameters);
  for (let index = 0; index < hints.length; index++) {
    const parameter = hints[index]!;
    const buffer = BACK_BUFFER_OF[parameter.hint];
    if (parameter.clampsStoredSampler && buffers.clamped)
      parameter.bindEachRender(buffers.clamped[buffer], bind);
    else if (buffer === 'normalRoughness' && buffers.liveNormalRoughness)
      parameter.bindEachRender(buffers.liveNormalRoughness, bind);
    else parameter.bindTexture(buffers[buffer], bind);
  }
}

function roughnessLimiterOf(scene: SpatialFrame): RoughnessLimiter {
  return scene.roughnessLimiter ?? GODOT_ROUGHNESS_LIMITER;
}

/** render_forward_clustered.cpp:1876,2162,2381,2788 */
function usesRoughnessLimiter(frame: SpatialFrame): boolean {
  return (
    frame.drawsColour !== false &&
    !frame.shadowCast &&
    !frame.isAlphaPass &&
    roughnessLimiterOf(frame).isEnabled
  );
}

// A projection already has a distinct lifetime for each version of a camera's lens.
const projectionListOf = perObject((matrix: THREE.Matrix4) => [matrix]);

function sizeReader() {
  const heldBy = perObject<THREE.Camera, { value?: THREE.Vector2 }>(() => ({}));
  return /** @perFrame */ (camera: THREE.Camera, x: number, y: number) => {
    const held = heldBy(camera);
    const last = held.value;
    if (last && Object.is(last.x, x) && Object.is(last.y, y)) return last;
    held.value = new THREE.Vector2(x, y);
    return held.value;
  };
}

// A material can still hold any prior value when another draw changes the viewport or environment.
const viewportOf = sizeReader();
const pixelOf = sizeReader();
const ambientOf = perObject<THREE.Camera, { value?: THREE.Vector4 }>(() => ({}));

/** @perFrame */
function ambientValue({ camera, ambientLight, sky }: SpatialFrame): THREE.Vector4 {
  const { r, g, b } = ambientLight;
  const energy = sky?.energyMultiplier ?? 1;
  const held = ambientOf(camera);
  const last = held.value;
  if (
    last &&
    Object.is(last.x, r) &&
    Object.is(last.y, g) &&
    Object.is(last.z, b) &&
    Object.is(last.w, energy)
  )
    return last;
  held.value = new THREE.Vector4(r, g, b, energy);
  return held.value;
}

/** The template's `scene_data.viewport_size`, which an emulated point's size is measured in. */
export const VIEWPORT_SIZE = `${SCENE_DATA}.viewport_size`;

/** Each member of `SceneData` the colour pass of an unlit scene reads (`render_scene_data_rd.cpp:72-290`). */
export const SCENE_BINDINGS: readonly Binding<SpatialFrame>[] = [
  {
    uniform: `${SCENE_DATA}.projection_matrix`,
    godot: 'render_scene_data_rd.cpp:88',
    /** @perFrame */
    value: (frame) => frame.projection,
  },
  {
    uniform: `${SCENE_DATA}.inv_projection_matrix`,
    godot: 'render_scene_data_rd.cpp:89',
    /** @perFrame */
    value: (frame) => frame.inverseProjection,
  },
  {
    uniform: `${SCENE_DATA}.inv_view_matrix`,
    godot: 'render_scene_data_rd.cpp:90',
    /** @perFrame */
    value: ({ camera }) => inverseViewOf(camera, camera.matrixWorld),
  },
  {
    uniform: `${SCENE_DATA}.view_matrix`,
    godot: 'render_scene_data_rd.cpp:91',
    /** @perFrame */
    value: ({ camera }) => viewOf(camera, camera.matrixWorldInverse),
  },
  {
    uniform: `${SCENE_DATA}.projection_matrix_view`,
    godot: 'render_scene_data_rd.cpp:100-101',
    /** @perFrame */
    value: (frame) => projectionListOf(frame.projection),
  },
  {
    uniform: `${SCENE_DATA}.inv_projection_matrix_view`,
    godot: 'render_scene_data_rd.cpp:102',
    /** @perFrame */
    value: (frame) => projectionListOf(frame.inverseProjection),
  },
  {
    uniform: `${SCENE_DATA}.main_cam_inv_view_matrix`,
    godot: 'render_scene_data_rd.cpp:110',
    /** @perFrame */
    value: ({ mainCamera, camera }) => {
      const main = mainCamera ?? camera;
      return mainInverseOf(main, main.matrixWorld);
    },
  },
  {
    uniform: `${SCENE_DATA}.z_far`,
    godot: 'render_scene_data_rd.cpp:116',
    /** @perFrame */
    value: (scene) => scene.camera.far,
  },
  {
    uniform: `${SCENE_DATA}.z_near`,
    godot: 'render_scene_data_rd.cpp:117',
    /** @perFrame */
    value: (scene) => scene.camera.near,
  },
  {
    uniform: `${SCENE_DATA}.camera_visible_layers`,
    godot: 'render_scene_data_rd.cpp:127',
    /** @perFrame */
    value: ({ camera }) => cameraVisibleLayersOf(camera),
  },
  // The opaque pass applies no alpha multiplier without motion vectors (`render_forward_clustered.cpp:2162`).
  /** @perFrame */
  { uniform: `${SCENE_DATA}.pass_alpha_multiplier`, godot: 'render_scene_data_rd.cpp:128', value: () => 1 },
  {
    uniform: VIEWPORT_SIZE,
    godot: 'render_scene_data_rd.cpp:130-131',
    /** @perFrame */
    value: ({ camera, shadowViewport, width, height }) =>
      viewportOf(camera, shadowViewport?.x ?? width, shadowViewport?.y ?? height),
  },
  {
    uniform: `${SCENE_DATA}.screen_pixel_size`,
    godot: 'render_scene_data_rd.cpp:133-135',
    /** @perFrame */
    value: ({ camera, shadowScreen, width, height }) =>
      pixelOf(camera, 1 / (shadowScreen?.x ?? width), 1 / (shadowScreen?.y ?? height)),
  },
  /** @perFrame */
  { uniform: `${SCENE_DATA}.time`, godot: 'render_scene_data_rd.cpp:149', value: (scene) => scene.time },
  {
    uniform: `${SCENE_DATA}.flags`,
    godot:
      'render_scene_data_rd.cpp:121, 155, 188-199, 208, 228, 258-259; render_forward_clustered.cpp:2162, 2381',
    /** @perFrame */
    value: (frame) =>
      SceneDataFlag.USE_AMBIENT_LIGHT |
      shadowFlagsOf(frame.shadowCast) |
      skyFlagsOf(frame.sky) |
      (usesRoughnessLimiter(frame) ? SceneDataFlag.USE_ROUGHNESS_LIMITER : 0) |
      (frame.fog ? SceneDataFlag.USE_FOG : 0),
  },
  {
    uniform: `${SCENE_DATA}.opaque_prepass_threshold`,
    godot: 'render_forward_clustered.cpp:1791, 2770',
    // Only the depth variants read it, so the colour pass's 0 is left out.
    /** @perFrame */
    value: (frame) => (frame.shadowCast ? SHADOW_PASS_OPAQUE_THRESHOLD : DEPTH_PREPASS_OPAQUE_THRESHOLD),
  },
  {
    uniform: `${SCENE_DATA}.dual_paraboloid_side`,
    godot: 'render_forward_clustered.cpp:2769',
    /** @perFrame */
    value: (frame) => frame.shadowCast?.paraboloidSide ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.ambient_light_color_energy`,
    godot: 'render_scene_data_rd.cpp:165-185, 229-233',
    // The alpha is the background energy, which every read of the sky takes (`:167`).
    value: ambientValue,
  },
  {
    uniform: `${SCENE_DATA}.emissive_exposure_normalization`,
    godot: 'render_scene_data_rd.cpp:239, 254',
    /** @perFrame */
    value: ({ emissiveExposure }) => emissiveExposure,
  },
  {
    uniform: `${SCENE_DATA}.roughness_limiter_amount`,
    godot: 'render_scene_data_rd.cpp:261',
    /** @perFrame */
    value: (frame) => roughnessLimiterOf(frame).amount,
  },
  {
    uniform: `${SCENE_DATA}.roughness_limiter_limit`,
    godot: 'render_scene_data_rd.cpp:262',
    /** @perFrame */
    value: (frame) => roughnessLimiterOf(frame).limit,
  },
];

/**
 * Call on every draw. Outside a draw hook this writes the material's own blocks.
 * @param scene If shareWithinPass is true and a shared value changes, supply a new scene record.
 * The drawn lightmap and paired lights can change with each object.
 * @perFrame
 */
export function writeSpatialBindings(spatial: TranspiledSpatial, scene: SpatialScene): void {
  writeScenePass(spatial, scene);
}

// Names, not values: JSON of a texture in the render would hold its whole image.
function fieldsOf(render: unknown): string {
  if (typeof render !== 'object' || render === null) return String(render);
  let fields = '';
  for (const field in render) fields += fields ? `, ${field}` : field;
  return fields ? `the fields ${fields}` : 'an object with no enumerable fields';
}

/**
 * Writes the specialisations of `spatial`, which pick the colour pass's program.
 * @perFrame
 */
export function specialiseSpatial(spatial: TranspiledSpatial, render: SpecialisedRender): void {
  // A JavaScript caller that passes the fog alone would drop the fog bit with no type error.
  if (typeof render?.drawsDirectionalSoftShadows !== 'boolean') {
    throw new Error(`expected a render with drawsDirectionalSoftShadows, got ${fieldsOf(render)}`);
  }
  if (!Array.isArray(render.directionalLights)) {
    throw new Error(`expected a render with directionalLights, got ${fieldsOf(render)}`);
  }
  if (typeof render.holdsReflectionProbes !== 'boolean') {
    throw new Error(`expected a render with holdsReflectionProbes, got ${fieldsOf(render)}`);
  }
  spatial.bindings.specialise?.(spatial, render);
}

/**
 * render_forward_clustered.cpp:689-780
 * @perFrame
 */
function writeForwardScene(writers: SceneWriters, scene: SpatialScene, alpha: boolean): void {
  writeBindings(SCENE_BINDINGS, writers, spatialFrameOf(scene, alpha));
  writeBindings(FOG_BINDINGS, writers, scene);
  writeBindings(VOLUMETRIC_FOG_BINDINGS, writers, scene);
  writeBindings(DIRECTIONAL_LIGHT_BINDINGS, writers, scene);
  writeBindings(DIRECTIONAL_SHADOW_SCENE_BINDINGS, writers, scene);
  writeBindings(SCENE_SKY_BINDINGS, writers, scene);
  writeBindings(POSITIONAL_SHADOW_SCENE_BINDINGS, writers, scene);
  writeBindings(REFLECTION_SCENE_BINDINGS, writers, scene);
  writeBindings(SCREEN_SPACE_BINDINGS, writers, scene);
}

/** @perFrame */
function bindForwardTextures({ textures }: SceneTargets, scene: SpatialScene, bind: BindTexture): void {
  bindVolumetricFog(textures, scene.volumetricFog, bind);
  bindSkyLayers(textures, scene.sky, bind);
  bindDirectionalShadowAtlas(textures, scene.directionalShadowAtlas, bind);
  bindPositionalShadowAtlas(textures, scene.positionalShadowAtlas, bind);
  bindAreaLightTextures(textures, scene.areaLightTextures, bind);
  bindScreenSpaceBuffers(textures, scene.screenSpaceEffects, bind);
}

/** @perFrame */
export function writeForwardBindings(
  spatial: TranspiledSpatial,
  scene: SpatialScene,
  writers: SceneWriters | null = spatial.uniforms,
  bind: BindTexture | null = bindTexture,
  pass?: SceneWrite,
  targets: SceneTargets = spatial
): void {
  if (writers) writeForwardScene(writers, scene, spatial.material.transparent);
  if (bind) {
    bindForwardTextures(targets, scene, bind);
    if (targets.textures === spatial.textures) bindBackBuffers(spatial, scene.backBuffers, bind);
  }
  // A shadow or depth draw reads no element, and its camera would rebuild the colour view's cluster.
  if (scene.drawsColour !== false) bindSceneElements(spatial, scene, writers, bind, targets, pass);
}

/**
 * Writes the specialisation constants of a Forward+ program.
 * @perFrame
 */
export function specialiseForward(spatial: TranspiledSpatial, render: SpecialisedRender): void {
  const fitted = fittedRenderOf(spatial, render);
  writeBindings(PACKED_SPECIALISATIONS, spatial.specialisations, fitted);
  writeBindings(EFFECT_SPECIALISATIONS, spatial.specialisations, fitted);
  specialiseAreaLights(spatial.specialisations, fitted.drawsAreaLights === true);
}

/**
 * Specialises `spatial` without scene features until `rebuild` counts at most `limit`. False if none fits.
 * @notPerFrame only a program past the limit fits, once for each build
 */
export function fitForward(
  spatial: TranspiledSpatial,
  samplers: number,
  limit: number,
  rebuild: () => number
): boolean {
  const restoreDrops = dropsToRestore(spatial);
  for (let built = samplers; built > limit; built = rebuild()) {
    const render = dropNextFeatures(spatial, built, limit);
    if (render) specialiseForward(spatial, render);
    else return failFit(spatial, restoreDrops(), rebuild);
  }
  return true;
}

// A separate-specular program shares the colour program's drops, so a failed fit of it keeps none of them.
function failFit(
  spatial: TranspiledSpatial,
  restored: SpecialisedRender | null,
  rebuild: () => number
): false {
  const { version } = spatial.material;
  if (restored) specialiseForward(spatial, restored);
  // three caches the last build under the key of the first (r187 `WebGLRenderer.js:2222-2275`).
  if (spatial.material.version !== version) rebuild();
  return false;
}

/** One draw of a transpiled material: its render, camera, scene, object and the material drawing it. */
export interface SpatialDraw {
  /** Counts the renders of the renderer's node handler, so a draw tells a new render from its own. */
  readonly renderId: number;
  readonly camera: THREE.Camera;
  /** The outer render's camera, which a shadow draw keeps as Godot's main camera. */
  readonly mainCamera: THREE.Camera;
  readonly scene: THREE.Scene;
  readonly object: THREE.Object3D;
  readonly material: THREE.Material;
}

/**
 * Runs `draw` with `state` before each draw of the material or its depth materials.
 * @notPerFrame a surface registers its hook once
 */
export function beforeEachDraw<State>(
  spatial: TranspiledSpatial,
  draw: (drawn: SpatialDraw, state: State) => void,
  state?: State
): void {
  // Three keys the first program before its blocks supply the layout (WebGLNodesHandler.js:315-355).
  const layout = spatial.specialisations.get(CLUSTER_LAYOUT);
  if (layout) layout.value = ClusterLayout.FROM_DRAW;
  // `renderId`, not `frameId`: a probe capture and the view it lights draw in one frame, with other lights.
  spatial.drawHooks.add((frame: NodeFrame) => draw(spatialDrawOf(frame), state as State));
}

/** @perFrame */
export function spatialDrawOf({ renderId, camera, scene, object, material }: NodeFrame): SpatialDraw {
  return {
    renderId,
    camera: casterCameraNow() ?? camera!,
    mainCamera: camera!,
    scene: scene!,
    object: object!,
    material: material!,
  };
}

/** The flags of a shadow draw (`render_scene_data_rd.cpp:121, 155`), none for any other draw. */
function shadowFlagsOf(cast: ShadowCast | undefined): number {
  if (!cast) return 0;
  return SceneDataFlag.IN_SHADOW_PASS | (cast.usesPancake ? SceneDataFlag.USE_PANCAKE_SHADOWS : 0);
}

/** The three rows of Godot's transposed 3x4 transform occupy the first three columns. */
function columnsOf(source: THREE.Matrix4): THREE.Matrix4 {
  const matrix = source.clone().transpose();
  matrix.elements.fill(0, 12);
  return matrix;
}

const inverseViewOf = matrixResult(columnsOf);
const viewOf = matrixResult(columnsOf);
const mainInverseOf = matrixResult((source: THREE.Matrix4) => source.clone());
