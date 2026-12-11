/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  VOLUMETRIC_FOG_DEFAULTS,
  volumetricFogFrustum,
  volumetricFogGrid,
  volumetricFogLookup,
  type FogProjection,
  type VolumetricFogGrid,
  type VolumetricFogProjectSettings,
} from '../../../godot/rendering/environment/volumetricFog.js';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import type { ComputeDraw } from '../../template/compute/emitComputePass.js';
import {
  COMPUTE_IMAGE_SIZE,
  COMPUTE_LANE_IMAGES,
  COMPUTE_LAYERS_ACROSS,
} from '../../template/compute/texelNames.js';
import { writeBindings } from '../../uniforms/bindingTable.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { createFirstOpaqueSentinel, type OpaqueSentinel } from '../../pipeline/opaqueSentinel.js';
import type { SkyVolumetricFog } from '../../sky/skyBindings.js';
import { spatialFrameOf, type SpatialFrame, type SpatialScene } from '../../spatial/spatialBindings.js';
import { showSceneElements } from '../../spatial/sceneElements.js';
import { bindRadianceLayers } from '../../spatial/sceneSky.js';
import { bindDirectionalShadowAtlas, DIRECTIONAL_LIGHT_BINDINGS } from '../../spatial/directionalLights.js';
import { bindPositionalShadowAtlas } from '../../spatial/positionalShadows.js';
import type { Cluster } from '../../spatial/cluster/cluster.js';
import { FogDensityMaps, type FogSceneParams } from '../fogDensityMaps.js';
import type { TranspiledFog } from '../transpileFog.js';
import {
  emptyFogVolumeDispatch,
  writeFogVolumeDispatch,
  type FogVolumeView,
  type PlacedFogVolume,
} from './fogVolumeDispatch.js';
import {
  FOG_SKY_TEXTURE,
  fogProcessDispatches,
  type FogProcessDispatch,
  type FogProcessMode,
} from './fogProcessDispatches.js';

/** The Environment's volumetric fog as `fog.cpp:1042-1131` reads it, its colours linear. */
export interface VolumetricFogEnvironment {
  readonly density: number;
  /** `volumetric_fog_albedo`, the medium's scattering. */
  readonly albedo: THREE.Color;
  readonly emission: THREE.Color;
  readonly emissionEnergy: number;
  /** `volumetric_fog_anisotropy`, the Henyey-Greenstein `g`. */
  readonly anisotropy: number;
  readonly length: number;
  /** The stored `volumetric_fog_detail_spread`, which the Environment clamps to 0.5 to 6. */
  readonly detailSpread: number;
  /** `volumetric_fog_ambient_inject` times `ambient_light_energy`. */
  readonly ambientInject: number;
  /** `ambient_light_color`. */
  readonly ambientColor: THREE.Color;
  /** `ambient_light_sky_contribution`. */
  readonly skyContribution: number;
  readonly skyAffect: number;
  readonly temporalReprojection: boolean;
  readonly temporalReprojectionAmount: number;
}

/** A FogVolume the frame shows, and the fog shader of its material. */
export interface FogVolume extends PlacedFogVolume {
  readonly fog: TranspiledFog;
}

/** What one view's fog reads: its scene, its Environment, the project and the FogVolumes it shows. */
export interface VolumetricFogFrame {
  /** The scene the fog lights its froxels from: its camera, size, lights, shadow atlases and sky. */
  readonly scene: SpatialScene;
  readonly environment: VolumetricFogEnvironment;
  /** Godot's defaults when left out. */
  readonly project?: VolumetricFogProjectSettings;
  /** None when left out. */
  readonly volumes?: readonly FogVolume[];
}

/** Godot's `VolumetricFog::MAX_TEMPORAL_FRAMES` (`fog.h:204`). */
const MAX_TEMPORAL_FRAMES = 16;

/** A froxel volume: `RGBA16F`, read through Godot's linear clamped sampler (`fog.cpp:463-485`). */
function froxelTarget(name: string): THREE.WebGL3DRenderTarget {
  const target = new THREE.WebGL3DRenderTarget(1, 1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  target.texture.name = name;
  return target;
}

/** The view-space corner of the frustum at the clip-space depth `ndcZ`. */
function sectionAt(camera: THREE.Camera, ndcZ: number, section: THREE.Vector3): THREE.Vector3 {
  return section.set(1, 1, ndcZ).applyMatrix4(camera.projectionMatrixInverse);
}

const near = new THREE.Vector3();
const far = new THREE.Vector3();

/**
 * The camera's projection as the fog reads it: its near and far sections in view space.
 * @perFrame
 */
function fogProjection(camera: THREE.Camera): FogProjection {
  sectionAt(camera, -1, near);
  sectionAt(camera, 1, far);
  return {
    near: -near.z,
    far: -far.z,
    nearHalfExtents: { x: Math.abs(near.x), y: Math.abs(near.y) },
    farHalfExtents: { x: Math.abs(far.x), y: Math.abs(far.y) },
    isOrthographic: (camera as THREE.OrthographicCamera).isOrthographicCamera === true,
  };
}

/** `VolumetricFogShader::ParamsUBO` (`fog.h:186-233`), by its uniform names. */
// A type, not an interface: it is a `PassValues`, which an interface's open members are not.
type ProcessParams = {
  'params.fog_frustum_size_begin': THREE.Vector2;
  'params.fog_frustum_size_end': THREE.Vector2;
  'params.fog_frustum_end': number;
  'params.ambient_inject': number;
  'params.z_far': number;
  'params.filter_axis': number;
  'params.ambient_color': THREE.Color;
  'params.sky_contribution': number;
  'params.fog_volume_size': THREE.Vector3;
  'params.directional_light_count': number;
  'params.base_emission': THREE.Color;
  'params.base_density': number;
  'params.base_scattering': THREE.Color;
  'params.phase_g': number;
  'params.detail_spread': number;
  'params.gi_inject': number;
  'params.max_voxel_gi_instances': number;
  'params.cluster_type_size': number;
  'params.screen_size': THREE.Vector2;
  'params.cluster_shift': number;
  'params.cluster_width': number;
  'params.max_cluster_element_count_div_32': number;
  'params.use_temporal_reprojection': boolean;
  'params.temporal_frame': number;
  'params.temporal_blend': number;
  'params.sky_border_size': THREE.Vector2;
  'params.cam_rotation': THREE.Matrix4;
  'params.to_prev_view': THREE.Matrix4;
  'params.radiance_inverse_xform': THREE.Matrix3;
  [COMPUTE_LANE_IMAGES]: THREE.Texture | null;
  [COMPUTE_IMAGE_SIZE]: THREE.Vector3 | null;
  [COMPUTE_LAYERS_ACROSS]: number;
  prev_density_texture: THREE.Texture | null;
  source_map: THREE.Texture | null;
  density_map: THREE.Texture | null;
};

function processParams(): ProcessParams {
  return {
    'params.fog_frustum_size_begin': new THREE.Vector2(),
    'params.fog_frustum_size_end': new THREE.Vector2(),
    'params.fog_frustum_end': 0,
    'params.ambient_inject': 0,
    'params.z_far': 0,
    'params.filter_axis': 0,
    'params.ambient_color': new THREE.Color(),
    'params.sky_contribution': 0,
    'params.fog_volume_size': new THREE.Vector3(),
    'params.directional_light_count': 0,
    'params.base_emission': new THREE.Color(),
    'params.base_density': 0,
    'params.base_scattering': new THREE.Color(),
    'params.phase_g': 0,
    'params.detail_spread': 0,
    'params.gi_inject': 0,
    'params.max_voxel_gi_instances': 0,
    'params.cluster_type_size': 0,
    'params.screen_size': new THREE.Vector2(),
    'params.cluster_shift': 0,
    'params.cluster_width': 0,
    'params.max_cluster_element_count_div_32': 0,
    'params.use_temporal_reprojection': false,
    'params.temporal_frame': 0,
    'params.temporal_blend': 0,
    'params.sky_border_size': new THREE.Vector2(),
    'params.cam_rotation': new THREE.Matrix4(),
    'params.to_prev_view': new THREE.Matrix4(),
    'params.radiance_inverse_xform': new THREE.Matrix3(),
    [COMPUTE_LANE_IMAGES]: null,
    [COMPUTE_IMAGE_SIZE]: null,
    [COMPUTE_LAYERS_ACROSS]: 0,
    prev_density_texture: null,
    source_map: null,
    density_map: null,
  };
}

/** The `VolumeUBO` the FogVolumes' fog shaders read (`fog.h:108`), overwritten by each run. */
function sceneParams(): FogSceneParams {
  return {
    fog_frustum_size_begin: new THREE.Vector2(),
    fog_frustum_size_end: new THREE.Vector2(),
    fog_frustum_end: 0,
    z_near: 0,
    z_far: 0,
    time: 0,
    fog_volume_size: new THREE.Vector3(),
    use_temporal_reprojection: false,
    temporal_frame: 0,
    detail_spread: 1,
    temporal_blend: 0,
    to_prev_view: new THREE.Matrix4(),
    transform: new THREE.Matrix4(),
  };
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** Scratch for the camera's basis, overwritten by each run. */
const cameraBasis = new THREE.Matrix3();

/**
 * One view's volumetric fog, as Godot's Forward+ renders it before the opaque pass (`fog.cpp:1045-1210`).
 * Call `run` once a frame after the shadow atlases draw, and hand its answer to the scene and the sky.
 */
export class VolumetricFogProcess {
  /** `light_density_map`, which the filter's second step writes back into. */
  private readonly lightDensity = froxelTarget('VolumetricFog.light_density_map');
  private readonly previousLightDensity = froxelTarget('VolumetricFog.prev_light_density_map');
  private readonly fogMap = froxelTarget('VolumetricFog.fog_map');
  private readonly densityMaps = new FogDensityMaps();
  private readonly params = processParams();
  private readonly volumeParams = sceneParams() as Writable<FogSceneParams>;
  private readonly volumeDispatch = emptyFogVolumeDispatch();
  private readonly mapsSize = new THREE.Vector3();
  private readonly groups: [number, number, number] = [0, 0, 0];
  /** The camera's world matrix at the last run, which the next reprojects from. Null before the first. */
  private previousCamera: THREE.Matrix4 | null = null;
  /** `RSG::rasterizer->get_frame_number()`, counted by runs. */
  private frame = 0;
  /** The volume the scene and the sky read, the same object every run rewrites. */
  readonly volume: Writable<SkyVolumetricFog> = {
    volume: this.fogMap.texture,
    inverseLength: 1,
    inverseDetailSpread: 1,
    skyAffect: 0,
    isLegacyBlending: false,
  };

  /**
   * Draws the view's froxels and integrates them, answering the volume the scene and the sky read, or
   * nothing for a grid with an empty side.
   * @perFrame
   */
  run(renderer: THREE.WebGLRenderer, frame: VolumetricFogFrame): SkyVolumetricFog | undefined {
    return drawOffscreen(renderer, this.runOffscreen, { renderer, frame });
  }

  /**
   * A sentinel three reaches first in each render's opaque list, after the shadow atlases draw, which
   * runs the fog with the frame `frameOf` gives.
   */
  createPass(frameOf: () => VolumetricFogFrame): OpaqueSentinel {
    return createFirstOpaqueSentinel('VolumetricFog', (renderer) => {
      this.run(renderer, frameOf());
    });
  }

  /** @perFrame */
  private readonly runOffscreen = ({
    renderer,
    frame,
  }: {
    renderer: THREE.WebGLRenderer;
    frame: VolumetricFogFrame;
  }): SkyVolumetricFog | undefined => {
    const project = frame.project ?? VOLUMETRIC_FOG_DEFAULTS;
    const { scene, environment } = frame;
    const grid = volumetricFogGrid(scene, project);
    if (grid.width < 1 || grid.height < 1) return undefined;
    this.fitTo(grid);
    const dispatches = fogProcessDispatches(renderer);
    const spatial = spatialFrameOf(scene, false);
    const density = dispatches.density.dispatch.draws;
    const cluster = this.bindScene(density, spatial);
    this.writeParams(spatial, environment, grid, cluster);
    this.addVolumes(renderer, frame, grid);
    this.process(renderer, dispatches, grid, environment, project);
    this.previousCamera ??= new THREE.Matrix4();
    this.previousCamera.copy(scene.camera.matrixWorld);
    this.frame++;
    return this.lookupOf(environment, project);
  };

  dispose(): void {
    this.lightDensity.dispose();
    this.previousLightDensity.dispose();
    this.fogMap.dispose();
    this.densityMaps.dispose();
  }

  private fitTo({ width, height, depth }: VolumetricFogGrid): void {
    const { width: held, height: heldHeight, depth: heldDepth } = this.fogMap;
    if (held === width && heldHeight === height && heldDepth === depth) return;
    for (const target of [this.lightDensity, this.previousLightDensity, this.fogMap])
      target.setSize(width, height, depth);
    this.previousCamera = null;
  }

  /**
   * Points the density pass at the scene's lights, shadow atlases and sky, and answers its cluster.
   * @perFrame
   */
  private bindScene(draws: readonly ComputeDraw[], frame: SpatialFrame): Cluster {
    let cluster!: Cluster;
    for (let index = 0; index < draws.length; index++) {
      const draw = draws[index]!;
      cluster = showSceneElements(draw.buffers, frame);
      writeBindings(DIRECTIONAL_LIGHT_BINDINGS, draw.uniforms, frame);
      bindDirectionalShadowAtlas(draw.textures, frame.directionalShadowAtlas);
      bindPositionalShadowAtlas(draw.textures, frame.positionalShadowAtlas);
      bindRadianceLayers(draw.textures.get(FOG_SKY_TEXTURE)!, frame.sky);
    }
    return cluster;
  }

  /** `fog.cpp:1045-1131`. @perFrame */
  private writeParams(
    { camera, width, height, sky, directionalLights }: SpatialFrame,
    environment: VolumetricFogEnvironment,
    { width: gridWidth, height: gridHeight, depth }: VolumetricFogGrid,
    cluster: Cluster
  ): void {
    const params = this.params;
    const projection = fogProjection(camera);
    const { begin, end } = volumetricFogFrustum(projection, environment.length);
    params['params.fog_frustum_size_begin'].set(begin.x, begin.y);
    params['params.fog_frustum_size_end'].set(end.x, end.y);
    params['params.ambient_inject'] = environment.ambientInject;
    params['params.z_far'] = projection.far;
    params['params.fog_frustum_end'] = environment.length;
    params['params.ambient_color'].copy(environment.ambientColor);
    params['params.sky_contribution'] = environment.skyContribution;
    params['params.fog_volume_size'].set(gridWidth, gridHeight, depth);
    params['params.directional_light_count'] = Math.min(directionalLights.length, MAX_DIRECTIONAL_LIGHTS);
    params['params.base_emission'].copy(environment.emission).multiplyScalar(environment.emissionEnergy);
    params['params.base_density'] = environment.density;
    params['params.base_scattering'].copy(environment.albedo);
    params['params.phase_g'] = environment.anisotropy;
    params['params.detail_spread'] = environment.detailSpread;
    // No VoxelGI in the package, so `gi_inject` reads no instance (`fog.cpp:1112`).
    params['params.max_voxel_gi_instances'] = 0;
    params['params.temporal_frame'] = this.frame % MAX_TEMPORAL_FRAMES;
    const cameraWorld = camera.matrixWorld;
    params['params.to_prev_view']
      .copy(this.previousCamera ?? cameraWorld)
      .invert()
      .multiply(cameraWorld);
    params['params.use_temporal_reprojection'] = environment.temporalReprojection;
    params['params.temporal_blend'] = environment.temporalReprojectionAmount;
    params['params.sky_border_size'].set(sky?.borderSize ?? 0, 1 - (sky?.borderSize ?? 0) * 2);
    params['params.cluster_shift'] = cluster.shift;
    params['params.max_cluster_element_count_div_32'] = cluster.maxElementsDiv32;
    params['params.cluster_type_size'] = cluster.typeSize;
    params['params.cluster_width'] = cluster.width;
    params['params.screen_size'].set(width, height);
    cameraBasis.setFromMatrix4(cameraWorld);
    // A `mat3x4` is a zero-padded square: its fourth row and column stay zero.
    params['params.cam_rotation'].setFromMatrix3(cameraBasis).elements[15] = 0;
    const radiance = params['params.radiance_inverse_xform'];
    if (sky) radiance.multiplyMatrices(sky.worldToSky, cameraBasis);
    else radiance.copy(cameraBasis);
  }

  /** Runs each FogVolume's fog shader into the maps the density pass reads (`fog.cpp:660-786`). @perFrame */
  private addVolumes(
    renderer: THREE.WebGLRenderer,
    frame: VolumetricFogFrame,
    grid: VolumetricFogGrid
  ): void {
    const { scene, environment, volumes } = frame;
    const params = this.params;
    const volume = this.volumeParams;
    volume.fog_frustum_size_begin.copy(params['params.fog_frustum_size_begin']);
    volume.fog_frustum_size_end.copy(params['params.fog_frustum_size_end']);
    volume.fog_frustum_end = environment.length;
    volume.z_near = fogProjection(scene.camera).near;
    volume.z_far = params['params.z_far'];
    volume.time = scene.time;
    volume.fog_volume_size.copy(params['params.fog_volume_size']);
    volume.use_temporal_reprojection = environment.temporalReprojection;
    volume.temporal_frame = params['params.temporal_frame'];
    volume.detail_spread = environment.detailSpread;
    volume.temporal_blend = environment.temporalReprojectionAmount;
    volume.to_prev_view.copy(params['params.to_prev_view']);
    volume.transform.copy(scene.camera.matrixWorld);
    this.densityMaps.begin(renderer, this.mapsSize.set(grid.width, grid.height, grid.depth));
    if (!volumes || volumes.length === 0) return;
    const view = this.volumeView(scene.camera, environment, grid);
    for (let index = 0; index < volumes.length; index++) {
      const fogVolume = volumes[index]!;
      if (!writeFogVolumeDispatch(fogVolume, scene.camera, view, this.volumeDispatch)) continue;
      this.densityMaps.add(renderer, fogVolume.fog, volume, this.volumeDispatch);
    }
  }

  private volumeView(
    camera: THREE.Camera,
    { length, detailSpread }: VolumetricFogEnvironment,
    grid: VolumetricFogGrid
  ): FogVolumeView {
    const projection = fogProjection(camera);
    const { x, y } = projection.nearHalfExtents;
    const { begin, end } = volumetricFogFrustum(projection, length);
    return { begin, end, grid, length, detailSpread, nearCornerDistance: Math.hypot(x, y, projection.near) };
  }

  /** The density, its copy into the history, the filter's two steps and the integration (`fog.cpp:1147-1205`). */
  private process(
    renderer: THREE.WebGLRenderer,
    dispatches: Readonly<Record<FogProcessMode, FogProcessDispatch>>,
    grid: VolumetricFogGrid,
    environment: VolumetricFogEnvironment,
    project: VolumetricFogProjectSettings
  ): void {
    const params = this.params;
    params['params.filter_axis'] = 0;
    params[COMPUTE_LANE_IMAGES] = this.densityMaps.texture;
    params[COMPUTE_IMAGE_SIZE] = this.mapsSize;
    params[COMPUTE_LAYERS_ACROSS] = this.densityMaps.layersAcross;
    params.prev_density_texture = this.previousLightDensity.texture;
    this.dispatch(renderer, dispatches.density, grid.depth, this.lightDensity);
    if (environment.temporalReprojection) {
      params.source_map = this.lightDensity.texture;
      this.dispatch(renderer, dispatches.copy, grid.depth, this.previousLightDensity);
    }
    if (project.useFilter) {
      params.source_map = this.lightDensity.texture;
      this.dispatch(renderer, dispatches.filter, grid.depth, this.fogMap);
      params['params.filter_axis'] = 1;
      params.source_map = this.fogMap.texture;
      this.dispatch(renderer, dispatches.filter, grid.depth, this.lightDensity);
    }
    params.density_map = this.lightDensity.texture;
    this.dispatch(renderer, dispatches.fog, 1, this.fogMap);
  }

  /** `compute_list_dispatch_threads` of the grid's columns and `depth` slices into `target`. @perFrame */
  private dispatch(
    renderer: THREE.WebGLRenderer,
    { dispatch, groupSize }: FogProcessDispatch,
    depth: number,
    target: THREE.WebGL3DRenderTarget
  ): void {
    const groups = this.groups;
    groups[0] = Math.ceil(target.width / groupSize[0]);
    groups[1] = Math.ceil(target.height / groupSize[1]);
    groups[2] = Math.ceil(depth / groupSize[2]);
    dispatch.run(renderer, groups, this.params, { target, size: [target.width, target.height] });
  }

  /** The scene's lookup of the volume (`render_forward_clustered.cpp:731-744`). @perFrame */
  private lookupOf(
    environment: VolumetricFogEnvironment,
    project: VolumetricFogProjectSettings
  ): SkyVolumetricFog {
    const { inverseLength, inverseSpread } = volumetricFogLookup(environment);
    const volume = this.volume;
    volume.inverseLength = inverseLength;
    volume.inverseDetailSpread = inverseSpread;
    volume.skyAffect = environment.skyAffect;
    volume.isLegacyBlending = project.useLegacyBlending;
    return volume;
  }
}
