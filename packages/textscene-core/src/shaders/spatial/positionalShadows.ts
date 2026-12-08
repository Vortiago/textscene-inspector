import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import type { Binding } from '../uniforms/bindingTable.js';
import { comparedTextureOf, UNBOUND_DEPTH } from '../language/comparedTextures.js';
import {
  SOFT_LOW_PENUMBRA_SAMPLES,
  SOFT_LOW_SHADOW_SAMPLES,
} from '../../godot/rendering/lights/softShadowKernel.js';
import { SCENE_DATA } from './sceneDataBlock.js';
import {
  bindShadowAtlasColour,
  shadowAtlasNode,
  softShadowKernelOf,
  type StoredDepthRead,
} from './shadowAtlasDepth.js';
import type { SpatialFrame } from './spatialBindings.js';

/** Where a draw's positional atlas reads go: the depth it compares and the colour it reads raw. */
export interface PositionalShadowAtlasTextures {
  readonly depth: THREE.DepthTexture;
  readonly colour: THREE.Texture;
}

/** `vec4 soft_shadow_kernel[32]` (`render_scene_data_rd.cpp:126`). */
const SOFT_SHADOW_KERNEL = softShadowKernelOf(SOFT_LOW_SHADOW_SAMPLES);

/** `vec4 penumbra_shadow_kernel[32]` (`render_scene_data_rd.cpp:125`). */
const PENUMBRA_SHADOW_KERNEL = softShadowKernelOf(SOFT_LOW_PENUMBRA_SAMPLES);

const pixelSize = new THREE.Vector2();

/** The members of the scene data the omni and spot shadows read. */
export const POSITIONAL_SHADOW_SCENE_BINDINGS: readonly Binding<SpatialFrame>[] = [
  {
    uniform: `${SCENE_DATA}.shadow_atlas_pixel_size`,
    godot: 'renderer_scene_render_rd.cpp:1381-1385',
    // The texture's texel: every viewport lays its slots out in one texture, from its origin.
    value: ({ positionalShadowAtlas }) => {
      const side = (positionalShadowAtlas?.depth.image as { width?: number } | undefined)?.width ?? 1;
      return pixelSize.set(1 / side, 1 / side);
    },
  },
  {
    uniform: `${SCENE_DATA}.soft_shadow_kernel`,
    godot: 'render_scene_data_rd.cpp:126',
    value: () => SOFT_SHADOW_KERNEL,
  },
  {
    uniform: `${SCENE_DATA}.penumbra_shadow_kernel`,
    godot: 'render_scene_data_rd.cpp:125',
    value: () => PENUMBRA_SHADOW_KERNEL,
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
  atlas: PositionalShadowAtlasTextures | undefined
): void {
  const node = textures.get(SHADOW_ATLAS);
  if (!node) return;
  comparedTextureOf(node).value = atlas?.depth ?? UNBOUND_DEPTH;
  bindShadowAtlasColour(node, atlas?.colour);
}
