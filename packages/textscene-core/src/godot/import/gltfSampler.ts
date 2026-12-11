import { TextureFilter } from '../rendering/materials/textureFilter';
import type { GltfJsonObject } from './gltf';

function samplerFilter(minFilter: unknown): number {
  // gltf_texture_sampler.h:87-102
  switch (minFilter) {
    case 9728: // NEAREST
      return TextureFilter.NEAREST;
    case 9729: // LINEAR
      return TextureFilter.LINEAR;
    case 9986: // NEAREST_MIPMAP_LINEAR
    case 9984: // NEAREST_MIPMAP_NEAREST
      return TextureFilter.NEAREST_WITH_MIPMAPS;
    default:
      return TextureFilter.LINEAR_WITH_MIPMAPS;
  }
}

/**
 * gltf_texture_sampler.h:83-85,131-136 writes wrapT into wrap_s, while wrap_t keeps its REPEAT default.
 * @canonical Read the material filter and repeat flag from a glTF sampler
 */
export function gltfMaterialSampler(sampler: GltfJsonObject | undefined) {
  const repeat = 10497;
  return { filter: samplerFilter(sampler?.minFilter), repeats: (sampler?.wrapT ?? repeat) === repeat };
}
