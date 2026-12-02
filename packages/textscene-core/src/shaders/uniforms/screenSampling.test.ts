import { describe, expect, it } from 'vitest';
import { backBufferOf } from './backBuffer.js';
import { readsThroughGpuSampler, type ScreenSampling } from './screenSampling.js';

const ANISOTROPIC: ScreenSampling = {
  isNearest: false,
  repeats: false,
  readsLevels: true,
  picksNearestLevel: false,
  anisotropy: 16,
};

describe("a back buffer read's anisotropic hint", () => {
  it("reads the depth through the GPU's sampler when the GPU filters float textures", () => {
    const { store } = backBufferOf('spatial', 'hint_depth_texture');

    expect(readsThroughGpuSampler(store, ANISOTROPIC, true)).toBe(true);
  });

  it('filters the depth by hand when the GPU has no linear filter of float textures', () => {
    const { store } = backBufferOf('spatial', 'hint_depth_texture');

    expect(readsThroughGpuSampler(store, ANISOTROPIC, false)).toBe(false);
  });

  it("reads the 8-bit screen through the GPU's sampler on any GPU", () => {
    const { store } = backBufferOf('spatial', 'hint_screen_texture');

    expect(readsThroughGpuSampler(store, ANISOTROPIC, false)).toBe(true);
  });

  it('filters a read without the anisotropic hint by hand', () => {
    const { store } = backBufferOf('spatial', 'hint_screen_texture');

    expect(readsThroughGpuSampler(store, { ...ANISOTROPIC, anisotropy: 1 }, true)).toBe(false);
  });
});
