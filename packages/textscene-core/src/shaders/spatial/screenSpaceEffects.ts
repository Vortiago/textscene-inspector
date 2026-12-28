import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import type { Binding } from '../uniforms/bindingTable.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import {
  SCREEN_SPACE_EFFECTS_FLAGS_RESOLVE_SSR,
  SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO,
  SCREEN_SPACE_EFFECTS_FLAGS_USE_SSIL,
  SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR,
} from '../../godot/rendering/forwardClustered.js';

/** What a render shows of its screen-space passes, which run before its opaque pass. */
export interface ScreenSpaceEffects {
  readonly showsOcclusion: boolean;
  /** Null for an occlusion the render shows but does not draw, which reads Godot's black default. */
  readonly occlusion: THREE.Texture | null;
  readonly lightAffect: number;
  readonly aoChannelAffect: number;
  /** `ssil_buffer`, null while the render shows no indirect light. */
  readonly indirectLight: THREE.Texture | null;
  /** `ssr_buffer`: the half-size trace resolved to full size, or the full-size chain the pass resolves. */
  readonly reflection: THREE.Texture | null;
  /** `ssr_mip_level_buffer`, which the pass reads only where it resolves. */
  readonly reflectionMipLevel: THREE.Texture | null;
  readonly resolvesReflection: boolean;
}

export function screenSpaceFlags(effects: ScreenSpaceEffects | undefined): number {
  if (!effects) return 0;
  const resolve = effects.resolvesReflection ? SCREEN_SPACE_EFFECTS_FLAGS_RESOLVE_SSR : 0;
  return (
    (effects.showsOcclusion ? SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO : 0) |
    (effects.indirectLight ? SCREEN_SPACE_EFFECTS_FLAGS_USE_SSIL : 0) |
    (effects.reflection ? SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR | resolve : 0)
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
  effects: ScreenSpaceEffects | undefined,
  bind: BindTexture = bindTexture
): void {
  const occlusion = textures.get('ao_buffer');
  if (occlusion) bind(occlusion, effects?.occlusion ?? BLACK());
  const indirectLight = textures.get('ssil_buffer');
  if (indirectLight) bind(indirectLight, effects?.indirectLight ?? BLACK());
  const reflection = textures.get('ssr_buffer');
  if (reflection) bind(reflection, effects?.reflection ?? BLACK());
  const mipLevel = textures.get('ssr_mip_level_buffer');
  if (mipLevel) bind(mipLevel, effects?.reflectionMipLevel ?? BLACK());
}
