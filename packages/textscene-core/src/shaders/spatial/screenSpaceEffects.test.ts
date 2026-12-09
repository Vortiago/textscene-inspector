import * as THREE from 'three';
import { texture } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { placeholderOf } from '../template/placeholderTextures.js';
import {
  bindScreenSpaceBuffers,
  screenSpaceFlags,
  SCREEN_SPACE_BINDINGS,
  type ScreenSpaceEffects,
} from './screenSpaceEffects.js';

const occlusion = new THREE.Texture();
const reflection = new THREE.Texture();
const mipLevel = new THREE.Texture();
const indirectLight = new THREE.Texture();

function effects(fields: Partial<ScreenSpaceEffects>): ScreenSpaceEffects {
  return {
    showsOcclusion: false,
    occlusion: null,
    lightAffect: 0.25,
    aoChannelAffect: 0.5,
    indirectLight: null,
    reflection: null,
    reflectionMipLevel: null,
    resolvesReflection: false,
    ...fields,
  };
}

describe('ss_effects_flags (render_forward_clustered.cpp:749-769)', () => {
  it('is 0 for a render that shows no effect', () => {
    expect(screenSpaceFlags(undefined)).toBe(0);
  });

  it('sets USE_SSAO while the render shows an occlusion and USE_SSR while it shows a reflection', () => {
    expect(screenSpaceFlags(effects({ showsOcclusion: true }))).toBe(1);
    expect(screenSpaceFlags(effects({ reflection }))).toBe(1 << 2);
    expect(screenSpaceFlags(effects({ showsOcclusion: true, reflection }))).toBe(1 | (1 << 2));
  });

  it('sets USE_SSIL while the render shows an indirect light', () => {
    expect(screenSpaceFlags(effects({ indirectLight }))).toBe(1 << 1);
  });

  it('sets RESOLVE_SSR with a full-size reflection the colour pass resolves', () => {
    expect(screenSpaceFlags(effects({ reflection, resolvesReflection: true }))).toBe((1 << 2) | (1 << 3));
  });

  it("writes the occlusion's light and channel affects", () => {
    const values = SCREEN_SPACE_BINDINGS.map(({ value }) => value({ screenSpaceEffects: effects({}) }));

    expect(values).toEqual([0.25, 0.5]);
  });
});

describe('the screen-space buffers (render_forward_clustered.cpp:3524-3650)', () => {
  const textures = () =>
    new Map<string, TextureNode>([
      ['ao_buffer', texture(placeholderOf('texture2D')) as TextureNode],
      ['ssr_buffer', texture(placeholderOf('texture2D')) as TextureNode],
      ['ssr_mip_level_buffer', texture(placeholderOf('texture2D')) as TextureNode],
      ['ssil_buffer', texture(placeholderOf('texture2D')) as TextureNode],
    ]);

  it("binds the render's occlusion and reflection", () => {
    const bound = textures();
    bindScreenSpaceBuffers(bound, effects({ showsOcclusion: true, occlusion, reflection }));

    expect([bound.get('ao_buffer')!.value, bound.get('ssr_buffer')!.value]).toEqual([occlusion, reflection]);
  });

  it("binds the render's indirect light, and Godot's black default where it shows none (:3615-3616)", () => {
    const [shown, unshown] = [textures(), textures()];
    bindScreenSpaceBuffers(shown, effects({ indirectLight }));
    bindScreenSpaceBuffers(unshown, effects({}));

    expect([shown, unshown].map((bound) => bound.get('ssil_buffer')!.value)).toEqual([
      indirectLight,
      placeholderOf('texture2D'),
    ]);
  });

  it("binds the reflection's mip levels, which a resolving colour pass reads", () => {
    const bound = textures();
    bindScreenSpaceBuffers(
      bound,
      effects({ reflection, reflectionMipLevel: mipLevel, resolvesReflection: true })
    );

    expect(bound.get('ssr_mip_level_buffer')!.value).toBe(mipLevel);
  });

  it("binds Godot's black default for an occlusion the render shows but does not draw", () => {
    const bound = textures();
    bindScreenSpaceBuffers(bound, effects({ showsOcclusion: true }));

    expect(bound.get('ao_buffer')!.value).toBe(placeholderOf('texture2D'));
  });
});
