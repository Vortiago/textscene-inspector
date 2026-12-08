import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import type { Binding } from '../uniforms/bindingTable.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import {
  SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO,
  SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR,
} from '../../godot/rendering/forwardClustered.js';

/** What a render shows of its screen-space passes, which run before its opaque pass. */
export interface ScreenSpaceEffects {
  readonly showsOcclusion: boolean;
  /** Null for an occlusion the render shows but does not draw, which reads Godot's black default. */
  readonly occlusion: THREE.Texture | null;
  readonly lightAffect: number;
  readonly aoChannelAffect: number;
  /** Already resolved to full size with the tone map undone, so the colour pass sets no RESOLVE_SSR. */
  readonly reflection: THREE.Texture | null;
}

export function screenSpaceFlags(effects: ScreenSpaceEffects | undefined): number {
  if (!effects) return 0;
  return (
    (effects.showsOcclusion ? SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO : 0) |
    (effects.reflection ? SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR : 0)
  );
}

const DATA = 'implementation_data_block.data';

export const SCREEN_SPACE_BINDINGS: readonly Binding<{ readonly screenSpaceEffects?: ScreenSpaceEffects }>[] =
  [
    {
      uniform: `${DATA}.ssao_light_affect`,
      godot: 'render_forward_clustered.cpp:752',
      value: ({ screenSpaceEffects }) => screenSpaceEffects?.lightAffect ?? 0,
    },
    {
      uniform: `${DATA}.ssao_ao_affect`,
      godot: 'render_forward_clustered.cpp:751',
      value: ({ screenSpaceEffects }) => screenSpaceEffects?.aoChannelAffect ?? 0,
    },
  ];

const BLACK = (): THREE.Texture => placeholderOf('texture2D');

/** @perFrame */
export function bindScreenSpaceBuffers(
  textures: ReadonlyMap<string, TextureNode>,
  effects: ScreenSpaceEffects | undefined
): void {
  const occlusion = textures.get('ao_buffer');
  if (occlusion) occlusion.value = effects?.occlusion ?? BLACK();
  const reflection = textures.get('ssr_buffer');
  if (reflection) reflection.value = effects?.reflection ?? BLACK();
}
