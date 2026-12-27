/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  VOLUMETRIC_FOG_DEFAULTS,
  VOLUMETRIC_FOG_MAX_TEMPORAL_FRAMES,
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
import { setAtlasRead } from '../../pipeline/unlitMaterials.js';
import { createFirstOpaqueSentinel, type OpaqueSentinel } from '../../pipeline/opaqueSentinel.js';
import type { SkyVolumetricFog } from '../../sky/skyBindings.js';
import type { SpatialScene } from '../../spatial/spatialBindings.js';
import { showSceneElements } from '../../spatial/sceneElements.js';
import { bindRadianceLayers } from '../../spatial/sceneSky.js';
import { bindDirectionalShadowAtlas, DIRECTIONAL_LIGHT_BINDINGS } from '../../spatial/directionalLights.js';
import { bindPositionalShadowAtlas } from '../../spatial/positionalShadows.js';
import type { Cluster } from '../../spatial/cluster/cluster.js';
import { FogDensityMaps } from '../fogDensityMaps.js';
import { fogSceneParams } from '../fogSceneParams.js';
import type { TranspiledFog } from '../transpileFog.js';
import { emptyFogVolumeDispatch, writeFogVolumeDispatch, type PlacedFogVolume } from './fogVolumeDispatch.js';
import { emptyFogVolumeView, fogProjection, writeFogVolumeView } from './fogView.js';
import { froxelTarget } from './froxelTarget.js';
import { EMPTY_FOG_VOLUME } from '../../pipeline/fogVolumeTextureNode.js';
import { FOG_SKY_TEXTURE, fogProcessDispatch, type FogProcessMode } from './fogProcessDispatches.js';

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

/** The volume the scene and the sky read, which each run rewrites. */
type HeldVolume = { -readonly [Field in keyof SkyVolumetricFog]: SkyVolumetricFog[Field] };

/** The arguments of the run in progress, rewritten by each. */
interface RunArgs {
  renderer: THREE.WebGLRenderer | null;
  frame: VolumetricFogFrame | null;
}

/** Scratch for the camera's basis, overwritten by each run. */
const cameraBasis = new THREE.Matrix3();

/** One view's volumetric fog, drawn before the opaque pass as Forward+ does (`fog.cpp:1045-1210`). */
export class VolumetricFogProcess {
  /** `light_density_map`, which the filter's second step writes back into. */
  private readonly lightDensity = froxelTarget('VolumetricFog.light_density_map');
  private readonly previousLightDensity = froxelTarget('VolumetricFog.prev_light_density_map');
  private readonly fogMap = froxelTarget('VolumetricFog.fog_map');
  private readonly densityMaps = new FogDensityMaps();
  private readonly params = processParams();
  private readonly volumeParams = fogSceneParams();
  private readonly volumeView = emptyFogVolumeView();
  private readonly volumeDispatch = emptyFogVolumeDispatch();
  private readonly mapsSize = new THREE.Vector3();
  private readonly groups: [number, number, number] = [0, 0, 0];
  private readonly placement = {
    target: this.fogMap as THREE.WebGL3DRenderTarget,
    size: [0, 0] as [number, number],
  };
  private readonly runArgs: RunArgs = { renderer: null, frame: null };
  /** The camera's world matrix at the last run, which the next reprojects from. Null before the first. */
  private previousCamera: THREE.Matrix4 | null = null;
  /** `RSG::rasterizer->get_frame_number()`, counted by runs. */
  private frameNumber = 0;
  /** The volume the scene and the sky read, the same object every run rewrites. */
  readonly volume: HeldVolume = {
    needsFullCluster: true,
    volume: this.fogMap.texture,
    inverseLength: 1,
    inverseDetailSpread: 1,
    skyAffect: 0,
    isLegacyBlending: false,
  };

  /**
   * Draws and integrates the froxels into the volume the scene reads, or nothing for an empty grid.
   * @perFrame
   */
  run(renderer: THREE.WebGLRenderer, frame: VolumetricFogFrame): SkyVolumetricFog | undefined {
    const grid = volumetricFogGrid(frame.scene, frame.project ?? VOLUMETRIC_FOG_DEFAULTS);
    // Not `< 1`: a 0 by 0 view gives a grid of NaN.
    if (!(grid.width >= 1 && grid.height >= 1)) {
      this.volume.volume = EMPTY_FOG_VOLUME;
      return undefined;
    }
    const args = this.runArgs;
    args.renderer = renderer;
    args.frame = frame;
    return drawOffscreen(renderer, this.runOffscreen, args);
  }

  /** A sentinel first in each opaque list, after the shadow atlases, that runs the fog for `frameOf`. */
  createPass(frameOf: () => VolumetricFogFrame): OpaqueSentinel {
    const pass = createFirstOpaqueSentinel('VolumetricFog', (renderer) => {
      this.run(renderer, frameOf());
    });
    // The density pass reads both atlas colours in bindScene, even with no lit surfaces.
    setAtlasRead(pass.mesh.material, 'raw');
    return pass;
  }

  /** @perFrame */
  private readonly runOffscreen = (args: RunArgs): SkyVolumetricFog | undefined => {
    const renderer = args.renderer!;
    const frame = args.frame!;
    const project = frame.project ?? VOLUMETRIC_FOG_DEFAULTS;
    const { scene, environment } = frame;
    const grid = volumetricFogGrid(scene, project);
    this.fitTo(grid);
    scene.camera.updateWorldMatrix(true, false);
    const density = fogProcessDispatch(renderer, 'density').dispatch.draws;
    const cluster = this.bindScene(density, scene);
    const projection = fogProjection(scene.camera);
    this.writeParams(scene, environment, grid, cluster, projection);
    this.addVolumes(renderer, frame, grid, projection);
    this.process(renderer, grid, environment, project);
    this.previousCamera ??= new THREE.Matrix4();
    this.previousCamera.copy(scene.camera.matrixWorld);
    this.frameNumber++;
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
  private bindScene(draws: readonly ComputeDraw[], frame: SpatialScene): Cluster {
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
    { camera, width, height, sky, directionalLights }: SpatialScene,
    environment: VolumetricFogEnvironment,
    { width: gridWidth, height: gridHeight, depth }: VolumetricFogGrid,
    cluster: Cluster,
    projection: FogProjection
  ): void {
    const params = this.params;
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
    params['params.temporal_frame'] = this.frameNumber % VOLUMETRIC_FOG_MAX_TEMPORAL_FRAMES;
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
    { scene, environment, volumes }: VolumetricFogFrame,
    grid: VolumetricFogGrid,
    projection: FogProjection
  ): void {
    this.densityMaps.begin(renderer, this.mapsSize.set(grid.width, grid.height, grid.depth));
    if (!volumes || volumes.length === 0) return;
    const params = this.params;
    const volume = this.volumeParams;
    volume.fog_frustum_size_begin.copy(params['params.fog_frustum_size_begin']);
    volume.fog_frustum_size_end.copy(params['params.fog_frustum_size_end']);
    volume.fog_frustum_end = environment.length;
    volume.z_near = projection.near;
    volume.z_far = projection.far;
    volume.time = scene.time;
    volume.fog_volume_size.copy(params['params.fog_volume_size']);
    volume.use_temporal_reprojection = environment.temporalReprojection;
    volume.temporal_frame = params['params.temporal_frame'];
    volume.detail_spread = environment.detailSpread;
    volume.temporal_blend = environment.temporalReprojectionAmount;
    volume.to_prev_view.copy(params['params.to_prev_view']);
    volume.transform.copy(scene.camera.matrixWorld);
    const view = writeFogVolumeView(this.volumeView, scene.camera, projection, environment, grid);
    for (let index = 0; index < volumes.length; index++) {
      const fogVolume = volumes[index]!;
      if (!writeFogVolumeDispatch(fogVolume, scene.camera, view, this.volumeDispatch)) continue;
      this.densityMaps.add(renderer, fogVolume.fog, volume, this.volumeDispatch);
    }
  }

  /** Density, history copy, two filter steps and integration (`fog.cpp:1147-1205`). */
  private process(
    renderer: THREE.WebGLRenderer,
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
    params.source_map = this.lightDensity.texture;
    this.dispatch(renderer, 'density', grid.depth, this.lightDensity);
    if (environment.temporalReprojection) {
      this.dispatch(renderer, 'copy', grid.depth, this.previousLightDensity);
    }
    if (project.useFilter) {
      this.dispatch(renderer, 'filter', grid.depth, this.fogMap);
      params['params.filter_axis'] = 1;
      params.source_map = this.fogMap.texture;
      this.dispatch(renderer, 'filter', grid.depth, this.lightDensity);
    }
    params.density_map = this.lightDensity.texture;
    this.dispatch(renderer, 'fog', 1, this.fogMap);
  }

  /** `compute_list_dispatch_threads` of the grid's columns and `depth` slices into `target`. @perFrame */
  private dispatch(
    renderer: THREE.WebGLRenderer,
    mode: FogProcessMode,
    depth: number,
    target: THREE.WebGL3DRenderTarget
  ): void {
    const { dispatch, groupSize } = fogProcessDispatch(renderer, mode);
    const groups = this.groups;
    groups[0] = Math.ceil(target.width / groupSize[0]);
    groups[1] = Math.ceil(target.height / groupSize[1]);
    groups[2] = Math.ceil(depth / groupSize[2]);
    const placement = this.placement;
    placement.target = target;
    placement.size[0] = target.width;
    placement.size[1] = target.height;
    dispatch.run(renderer, groups, this.params, placement);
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
    volume.volume = this.fogMap.texture;
    return volume;
  }
}
