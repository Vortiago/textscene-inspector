import { describe, expect, it } from 'vitest';
import { TextureFilter } from '../rendering/materials/textureFilter';
import { gltfMaterialSampler } from './gltfSampler';

describe('gltfMaterialSampler', () => {
  it.each([
    [9728, TextureFilter.NEAREST],
    [9729, TextureFilter.LINEAR],
    [9984, TextureFilter.NEAREST_WITH_MIPMAPS],
    [9986, TextureFilter.NEAREST_WITH_MIPMAPS],
    [9985, TextureFilter.LINEAR_WITH_MIPMAPS],
    [9987, TextureFilter.LINEAR_WITH_MIPMAPS],
    [0, TextureFilter.LINEAR_WITH_MIPMAPS],
  ])('reads the material filter for glTF minFilter %s', (minFilter, expected) => {
    expect(gltfMaterialSampler({ minFilter }).filter).toBe(expected);
  });

  it('uses linear filtering with mipmaps and repeat for an absent sampler', () => {
    expect(gltfMaterialSampler(undefined)).toEqual({
      filter: TextureFilter.LINEAR_WITH_MIPMAPS,
      repeats: true,
    });
  });

  it('takes repeat from wrapT even when wrapS differs', () => {
    expect(gltfMaterialSampler({ wrapS: 33071, wrapT: 10497 }).repeats).toBe(true);
    expect(gltfMaterialSampler({ wrapS: 10497, wrapT: 33648 }).repeats).toBe(false);
  });
});
