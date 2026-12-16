import type * as THREE from 'three';
import type { DecalOrder, DecalSource } from '../../shaders/spatial/decalOrder.js';
import type { PairedLights } from '../../shaders/spatial/packedSpecialisation.js';
import type { SpatialDraw, SpatialScene } from '../../shaders/spatial/spatialBindings.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import type { TextureProperties } from '../../shaders/uniforms/textureProperties.js';
import type { surfaceAtlasInputs } from '../spatialShader/spatialSurface.js';
import type { SurfaceLightRow } from '../surfaceLight/positionalSurfaceLights.js';
import type { JobUploads } from './jobUploads.js';

type AtlasInputs = typeof surfaceAtlasInputs;

/** @perFrame */
export function recordSpatialSources(
  this: JobUploads,
  gl: THREE.WebGLRenderer,
  { object, material }: SpatialDraw,
  scene: SpatialScene,
  textures: TranspiledSpatial['textures'],
  inputs: AtlasInputs,
  pairs?: PairedLights
): void {
  this.atlasDraw(object, material);
  const layers = inputs.layers(object);
  const surface = layers && inputs.bounds(object);
  if (!surface) return;
  const { decals, lights } = inputs.elements();
  const { camera } = scene;
  const { frustum, matrix } = inputs;
  frustum.setFromProjectionMatrix(
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  if (scene.decals && textures.get('decal_atlas_srgb')?.value === scene.decals.atlas) {
    const color = inputs.properties(gl, scene.decals.atlas);
    const linear =
      textures.get('decal_atlas')?.value === scene.decals.linearAtlas
        ? inputs.properties(gl, scene.decals.linearAtlas)
        : undefined;
    recordDecals(this, inputs, decals.order, surface, layers, color, linear);
  }
  const projector = scene.lightProjectorAtlas;
  if (pairs?.hasProjector && projector && textures.get('light_projector_atlas')?.value === projector) {
    const atlas = inputs.properties(gl, projector);
    recordLights(this, inputs, lights.omniLights, surface, layers, atlas, scene);
    recordLights(this, inputs, lights.spotLights, surface, layers, atlas, scene);
  }
  const area = scene.areaLightTextures?.atlas;
  if (area && textures.get('area_light_atlas')?.value === area)
    recordLights(this, inputs, lights.areaLights, surface, layers, inputs.properties(gl, area), scene);
}

/** @perFrame */
function recordDecals(
  jobs: JobUploads,
  inputs: AtlasInputs,
  order: DecalOrder<DecalSource>,
  surface: THREE.Box3,
  layers: number,
  color: TextureProperties,
  linear?: TextureProperties
): void {
  const { volume, frustum } = inputs;
  for (let i = 0; i < order.order.length; i++) {
    const decal = order.decal(order.order[i]!);
    if (!(decal.look.cull_mask & layers)) continue;
    inputs.decalExtents(decal.look, volume.max);
    volume.min.copy(volume.max).negate();
    inputs.transformBox(volume, decal.matrixWorld);
    if (!volume.intersectsBox(surface) || !frustum.intersectsBox(volume)) continue;
    const albedo = decal.mapRect('albedo');
    if (albedo) {
      jobs.include(jobs.source(albedo), color, 'decal-atlas');
      // The template samples both linear maps inside the albedo branch.
      if (linear) {
        jobs.include(jobs.source(decal.mapRect('normal')), linear, 'decal-atlas');
        jobs.include(jobs.source(decal.mapRect('orm')), linear, 'decal-atlas');
      }
    }
    jobs.include(jobs.source(decal.mapRect('emission')), color, 'decal-atlas');
  }
}

/** @perFrame */
function recordLights(
  jobs: JobUploads,
  inputs: AtlasInputs,
  lights: readonly SurfaceLightRow[],
  surface: THREE.Box3,
  layers: number,
  atlas: TextureProperties,
  scene: SpatialScene
): void {
  const { volume, frustum } = inputs;
  const count = Math.min(lights.length, inputs.lightLimit);
  for (let i = 0; i < count; i++) {
    const light = lights[i]!;
    if (!light.source || !(light.cullMask & layers)) continue;
    if (scene.drawnLightmap && light.bakeMode === inputs.staticBake) continue;
    inputs.lightBox(light, volume);
    if (!volume.intersectsBox(surface) || !frustum.intersectsBox(volume)) continue;
    jobs.include(light.source, atlas, light.area ? 'area-light-atlas' : 'projector-atlas');
  }
}
