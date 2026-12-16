import * as THREE from 'three';
import type { ScopedReference } from './reading';
import { proceduralTexture3D } from './textures/resolveProceduralTexture.js';
import { TEXTURE_3D } from './textures/texture3d/kind.js';
import { texture3DPlaceholder } from './textures/texture2DPlaceholder.js';
import type { Texture3D } from './textures/texture3d/types.js';
import {
  useLayeredTextureState,
  type LayeredTextureSlot,
  type LayeredTextureState,
} from './useLayeredTexture.js';

const TEXTURE_3D_SLOT: LayeredTextureSlot<Texture3D, THREE.Data3DTexture> = {
  kind: TEXTURE_3D,
  procedural: proceduralTexture3D,
  placeholder: (source) => (source.form === 'emptyNoise' ? texture3DPlaceholder() : null),
  busType: 'texture3d',
  isBuilt: (texture): texture is THREE.Data3DTexture => texture instanceof THREE.Data3DTexture,
};

/** The volume a Texture3D slot reads (`NoiseTexture3D`, `ImageTexture3D` or an image), and its state. */
export function useTexture3DState(
  reference: ScopedReference | null
): LayeredTextureState<THREE.Data3DTexture> {
  return useLayeredTextureState(reference, TEXTURE_3D_SLOT);
}
