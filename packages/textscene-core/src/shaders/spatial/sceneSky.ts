import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { int, min, uniformArray } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import type { Binding } from '../uniforms/bindingTable.js';
import { roundedLayer } from '../language/textureLayer.js';
import { scaleLayerReads } from '../language/layerScaledReads.js';
import { skyLayersTextureNode } from '../sky/radianceTextureNode.js';
import { defaultTexture } from '../uniforms/defaultTextures.js';
import { SceneDataFlag } from '../../godot/rendering/sceneDataFlags.js';
import {
  MAX_ROUGHNESS_LOD,
  SKY_ROUGHNESS_LAYERS_DEFAULT,
} from '../../godot/rendering/environment/skyReflection.js';
import type { SpatialScene } from './spatialBindings.js';
import type { RadianceLayers } from '../sky/radiance/bakeSkyRadiance.js';
import { SCENE_DATA } from './sceneDataBlock.js';

/** The sky an Environment lights surfaces with: Godot's radiance octmap array and its settings. */
export interface SceneSky extends RadianceLayers {
  /** World to sky space: the inverse of `sky_rotation`'s basis. */
  readonly worldToSky: THREE.Matrix3;
  /** `background_energy_multiplier`. */
  readonly energyMultiplier: number;
  readonly iblExposure?: number;
  /** The sky's share of the ambient light, 0 when the ambient source takes none of it. */
  readonly ambientContribution: number;
  /** Whether the ambient source is the sky: the flag at any share (`render_scene_data_rd.cpp:189`). */
  readonly isAmbientSource: boolean;
  /** Whether the reflection source gives surfaces the sky (`render_scene_data_rd.cpp:196-199`). */
  readonly isReflected: boolean;
  /** GLES3's radiance cube, absent outside a gl_compatibility project. */
  readonly radianceCube?: THREE.CubeTexture;
}

/** The template's texture of the sky's layers. */
const RADIANCE_OCTMAP = 'radiance_octmap';

/** What a scene with no sky binds, as Godot binds a black array (`render_forward_clustered.cpp:3325`). */
const NO_LAYERS = defaultTexture('layers', 'black') as THREE.DataArrayTexture;

/** Each program's energies of its layers, by its texture node. Written only by `radianceOctmapNode`. */
// eslint-disable-next-line no-restricted-syntax -- `radianceOctmapNode` writes it, so no read builds a value and perObject does not fit.
const energiesOf = new WeakMap<TextureNode, { array: number[] }>();

/** The node of the sky's layers, whose reads scale by their layer's energy, as Godot bakes it into each. */
export function radianceOctmapNode(): TextureNode {
  const node = skyLayersTextureNode(NO_LAYERS);
  const energies = uniformArray(new Array<number>(SKY_ROUGHNESS_LAYERS_DEFAULT).fill(0), 'float');
  energiesOf.set(node, energies as unknown as { array: number[] });
  scaleLayerReads(node, (layer) => {
    // A layer past the array's last reads the last, as the texture clamps it.
    const index = min(roundedLayer(layer) as never, int(MAX_ROUGHNESS_LOD) as never);
    return energies.element(index) as unknown as Node;
  });
  return node;
}

/**
 * The scene data flags of `sky` (`render_scene_data_rd.cpp:188-199`).
 * @perFrame
 */
export function skyFlagsOf(sky: SceneSky | undefined): number {
  if (!sky) return 0;
  return (
    (sky.isAmbientSource ? SceneDataFlag.USE_AMBIENT_CUBEMAP : 0) |
    (sky.isReflected ? SceneDataFlag.USE_REFLECTION_CUBEMAP : 0)
  );
}

/**
 * Binds the layers of `sky` to `textures`, black with no sky.
 * @perFrame
 */
export function bindSkyLayers(
  textures: ReadonlyMap<string, TextureNode>,
  sky: SceneSky | undefined,
  bind: BindTexture = bindTexture
): void {
  const node = textures.get(RADIANCE_OCTMAP);
  if (node) bindRadianceLayers(node, sky, bind);
}

/**
 * Points a node of `radianceOctmapNode` at the sky's layers and their energies, or black for none.
 * @perFrame
 */
export function bindRadianceLayers(
  node: TextureNode,
  sky: SceneSky | undefined,
  bind: BindTexture = bindTexture
): void {
  bind(node, sky?.layers ?? NO_LAYERS);
  const energies = energiesOf.get(node)!.array;
  for (let layer = 0; layer < energies.length; layer++)
    energies[layer] = sky ? (sky.layerEnergies[Math.min(layer, sky.layerEnergies.length - 1)] ?? 0) : 0;
}

const radianceOf = perObject((_writer: object) => new THREE.Matrix3());
const cameraBasis = new THREE.Matrix3();

/**
 * Zero unless a surface reads the sky, as Godot writes it only then (`render_scene_data_rd.cpp:201-205`).
 * @perFrame
 */
export function radianceInverseXform(
  scene: Pick<SpatialScene, 'sky' | 'camera'>,
  writer: object = scene
): THREE.Matrix3 {
  const { sky, camera } = scene;
  const radianceBasis = radianceOf(writer);
  if (!sky || !skyFlagsOf(sky)) return radianceBasis.set(0, 0, 0, 0, 0, 0, 0, 0, 0);
  return radianceBasis.multiplyMatrices(sky.worldToSky, cameraBasis.setFromMatrix4(camera.matrixWorld));
}

/** Each member of `SceneData` the sky's light on a surface reads. */
export const SCENE_SKY_BINDINGS: readonly Binding<SpatialScene>[] = [
  {
    uniform: `${SCENE_DATA}.radiance_pixel_size`,
    godot: 'render_scene_data_rd.cpp:143; renderer_scene_render_rd.cpp:1396',
    value: ({ sky }) => sky?.pixelSize ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.radiance_border_size`,
    godot: 'render_scene_data_rd.cpp:144; renderer_scene_render_rd.cpp:1398',
    value: ({ sky }) => sky?.borderSize ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.radiance_inverse_xform`,
    godot: 'render_scene_data_rd.cpp:201-205',
    value: radianceInverseXform,
  },
  {
    uniform: `${SCENE_DATA}.ambient_color_sky_mix`,
    godot: 'render_scene_data_rd.cpp:169',
    value: ({ sky }) => sky?.ambientContribution ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.IBL_exposure_normalization`,
    godot: 'render_scene_data_rd.cpp:240-246, 255',
    value: ({ sky, emissiveExposure }) => (sky ? (sky.iblExposure ?? emissiveExposure) : 1),
  },
];
