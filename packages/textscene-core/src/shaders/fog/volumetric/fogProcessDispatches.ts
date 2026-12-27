import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { computePasses, type ComputePass } from '../../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../../template/compute/emitComputePass.js';
import { TiledDispatch } from '../../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../../template/link.js';
import { writeBindings } from '../../uniforms/bindingTable.js';
import type { SpatialScene } from '../../spatial/spatialBindings.js';
import type { Cluster } from '../../spatial/cluster/cluster.js';
import { FORWARD_BUFFERS_APART, showSceneElements } from '../../spatial/sceneElements.js';
import { bindRadianceLayers, radianceOctmapNode } from '../../spatial/sceneSky.js';
import {
  bindDirectionalShadowAtlas,
  DIRECTIONAL_LIGHT_BINDINGS,
  readDirectionalShadowAtlas,
} from '../../spatial/directionalLights.js';
import { bindPositionalShadowAtlas, readPositionalShadowAtlas } from '../../spatial/positionalShadows.js';
import { storedDepthReadFor } from '../../shadows/directional/pageStoredDepthRead.js';

const PROCESS = 'environment/volumetric_fog_process.glsl';

/** `VolumetricFogShader::ShaderVariant`'s modes, without SDFGI (`fog.cpp:314-318`). */
export type FogProcessMode = 'density' | 'filter' | 'fog' | 'copy';

const MODE_DEFINES: Readonly<Record<FogProcessMode, string>> = {
  density: '\n#define MODE_DENSITY\n',
  filter: '\n#define MODE_FILTER\n',
  fog: '\n#define MODE_FOG\n',
  copy: '\n#define MODE_COPY\n',
};

/** The maps FogVolumes add into, which `FogDensityMaps.begin` clears in place of `.glsl:685-693`. */
const VOLUME_MAPS: ReadonlySet<string> = new Set(['density_only_map', 'emissive_only_map', 'light_only_map']);

/** The sky's layers, the radiance read as the scene reads it (`fog.cpp:976-983`). */
const FOG_SKY_TEXTURE = 'sky_texture';

/** One mode's dispatch, and the invocations of its groups. */
export interface FogProcessDispatch {
  readonly dispatch: TiledDispatch;
  readonly groupSize: readonly [number, number, number];
}

/** One draw's sky and shadow atlas nodes, which the scene's bind functions point at a frame's textures. */
function processTextures(): Map<string, TextureNode> {
  const textures = new Map<string, TextureNode>([[FOG_SKY_TEXTURE, radianceOctmapNode()]]);
  readDirectionalShadowAtlas(textures, storedDepthReadFor(undefined));
  readPositionalShadowAtlas(textures, 'fetched');
  return textures;
}

function drawOf(pass: ComputePass, mode: FogProcessMode): ComputeDraw {
  const draw = emitComputePass(pass, undefined, FORWARD_BUFFERS_APART, processTextures());
  draw.mesh.name = PROCESS;
  draw.mesh.material.name = `MODE_${mode.toUpperCase()}`;
  return draw;
}

const isFroxelPass = ({ target }: ComputePass) => target.kind !== 'image' || !VOLUME_MAPS.has(target.name);

function newDispatch(mode: FogProcessMode): FogProcessDispatch {
  const passes = computePasses(ownTemplateStage(PROCESS, 'compute', MODE_DEFINES[mode])).filter(isFroxelPass);
  return {
    dispatch: new TiledDispatch(passes.map((pass) => drawOf(pass, mode))),
    groupSize: passes[0]!.groupSize,
  };
}

/** Each mode's dispatch per renderer, since a dispatch holds the render targets it tiles into. */
const dispatchesOf = perObject(
  (_renderer: THREE.WebGLRenderer): Readonly<Record<FogProcessMode, FogProcessDispatch>> => ({
    density: newDispatch('density'),
    filter: newDispatch('filter'),
    fog: newDispatch('fog'),
    copy: newDispatch('copy'),
  })
);

/** The renderer's dispatch of `mode`. @perFrame */
export function fogProcessDispatch(renderer: THREE.WebGLRenderer, mode: FogProcessMode): FogProcessDispatch {
  return dispatchesOf(renderer)[mode];
}

/**
 * Points the density pass at the scene's lights, shadow atlases and sky, and answers its cluster.
 * @perFrame
 */
export function bindDensityScene(renderer: THREE.WebGLRenderer, frame: SpatialScene): Cluster {
  const { draws } = fogProcessDispatch(renderer, 'density').dispatch;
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
