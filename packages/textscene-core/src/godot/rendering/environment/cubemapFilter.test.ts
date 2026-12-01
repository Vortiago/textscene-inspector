import { describe, expect, it } from 'vitest';
import { COMPATIBILITY_GGX_SAMPLES, cubemapFilterSamples, radianceCubeMipmaps } from './cubemapFilter';

describe('radianceCubeMipmaps', () => {
  it('is the mipmaps of the size less one, as rasterizer_scene_gles3.cpp:622 counts them', () => {
    expect(radianceCubeMipmaps(256)).toBe(7);
    expect(radianceCubeMipmaps(32)).toBe(4);
  });
});

describe('cubemapFilterSamples', () => {
  it('takes four times the project setting, as cubemap_filter.cpp:47 does', () => {
    expect(COMPATIBILITY_GGX_SAMPLES).toBe(128);
  });

  it.each([
    [1, 8],
    [2, 16],
    [3, 32],
    [4, 128],
    [6, 128],
  ])('draws layer %i from %i samples before it drops the ones below the horizon', (layer, count) => {
    expect(cubemapFilterSamples(layer, 7, 256).drawn).toBe(count);
  });

  it('keeps each sample above the horizon, with the weight its cosines sum to', () => {
    const { directions, count, weight } = cubemapFilterSamples(6, 7, 256);
    let sum = 0;
    for (let sample = 0; sample < count; sample++) {
      const z = directions[sample * 4 + 2]!;
      expect(z).toBeGreaterThan(0);
      sum += z;
    }
    expect(weight).toBeCloseTo(sum, 5);
  });

  it('reads the first sample of a layer along the normal at the mip of its solid angle', () => {
    // Hammersley 0 is (0, 0): the half vector and the light are the normal itself.
    const { directions } = cubemapFilterSamples(1, 7, 256);
    const roughness4 = (1 / 6) ** 8;
    const pdf = roughness4 / (Math.PI * roughness4 * roughness4) / 4 + 0.0001;
    const solidAngleSample = 1 / (8 * pdf + 0.0001);
    const solidAngleTexel = (4 * Math.PI) / (6 * 128 * 128);
    const mip = Math.max(0.5 * Math.log2(solidAngleSample / solidAngleTexel) + 1, 1);
    expect([...directions.slice(0, 4)].map((value) => +value.toFixed(4))).toEqual([0, 0, 1, +mip.toFixed(4)]);
  });
});
