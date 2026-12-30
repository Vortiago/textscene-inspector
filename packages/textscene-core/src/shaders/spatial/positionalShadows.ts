import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import type { WriterBinding } from '../uniforms/bindingTable.js';
import { bindComparedDepth } from '../language/comparedTextures.js';
import { SCENE_DATA } from './sceneDataBlock.js';
import {
  bindShadowAtlasColour,
  shadowAtlasNode,
  shadowKernelsOf,
  type StoredDepthRead,
} from './shadowAtlasDepth.js';
import type { SpatialScene } from './spatialBindings.js';
import { GODOT_SHADER_QUALITY } from './packedSpecialisation.js';
import { DEFAULT_SHADOW_QUALITY } from '../../godot/rendering/lights/softShadowKernel.js';

/** Where a draw's positional atlas reads go: the depth it compares and the colour it reads raw. */
export interface PositionalShadowAtlasTextures {
  readonly depth: THREE.DepthTexture;
  readonly colour: THREE.Texture;
}

const pixelSizeOf = perObject((_writer: object) => new THREE.Vector2());

/** The members of the scene data the omni and spot shadows read. */
export const POSITIONAL_SHADOW_SCENE_BINDINGS: readonly WriterBinding<SpatialScene>[] = [
  {
    uniform: `${SCENE_DATA}.shadow_atlas_pixel_size`,
    godot: 'renderer_scene_render_rd.cpp:1381-1385',
    // A texel of this viewport's atlas.
    value: (scene, writer) => {
      const { positionalShadowAtlas } = scene;
      const side = (positionalShadowAtlas?.depth.image as { width?: number } | undefined)?.width ?? 1;
      return pixelSizeOf(writer).set(1 / side, 1 / side);
    },
  },
  {
    uniform: `${SCENE_DATA}.soft_shadow_kernel`,
    godot: 'render_scene_data_rd.cpp:126',
    value: ({ quality = GODOT_SHADER_QUALITY }) =>
      shadowKernelsOf(quality.positionalShadows ?? DEFAULT_SHADOW_QUALITY).soft,
  },
  {
    uniform: `${SCENE_DATA}.penumbra_shadow_kernel`,
    godot: 'render_scene_data_rd.cpp:125',
    value: ({ quality = GODOT_SHADER_QUALITY }) =>
      shadowKernelsOf(quality.positionalShadows ?? DEFAULT_SHADOW_QUALITY).penumbra,
  },
];

/** The template's texture of the omni and spot shadows. */
const SHADOW_ATLAS = 'shadow_atlas';

/** Makes the template's reads of its positional atlas take Godot's depth. Call it before the emit. */
export function readPositionalShadowAtlas(textures: Map<string, TextureNode>, read: StoredDepthRead): void {
  textures.set(SHADOW_ATLAS, shadowAtlasNode(read));
}

/**
 * Binds the atlas to the template's reads. With none, a compare reads one texel.
 * @perFrame
 */
export function bindPositionalShadowAtlas(
  textures: ReadonlyMap<string, TextureNode>,
  atlas: PositionalShadowAtlasTextures | undefined,
  bind: BindTexture = bindTexture
): void {
  const node = textures.get(SHADOW_ATLAS);
  if (!node) return;
  bindComparedDepth(node, atlas?.depth, bind);
  bindShadowAtlasColour(node, atlas?.colour, bind);
}
