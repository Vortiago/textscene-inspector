/**
 * Godot's 2D placeholder, a magenta and black checkerboard four texels square with no mipmaps,
 * magenta in its top-left texel (`texture_storage.cpp:588-595`). A texture that holds no image
 * samples it: a ViewportTexture its scene never sets up (`viewport.cpp:168-173`) and a
 * GradientTexture2D with no gradient (`gradient_texture.cpp:229-233,400`).
 */

import * as THREE from 'three';
import { TEXTURE_STORAGE_DEFAULT_SIZE as SIZE } from '../../godot/rendering/textureStorage';
import { releasedOnUnmount } from '../../r3f/sharedTexture';
import { reverseRowsInPlace } from '../../utils/reversedRows';
import { colourDataTexture } from './colourDataTexture';
import { dataTexture3D } from './dataTexture3D';

const MAGENTA = [255, 0, 255, 255];
const BLACK = [0, 0, 0, 255];

/** Written once, on the first request. Every such slot shares it. */
let placeholder: THREE.DataTexture | undefined;
let volume: THREE.Data3DTexture | undefined;

// texture_storage.cpp:586-610,1478-1492
function checkerboard(depth: number): Uint8Array {
  const data = new Uint8Array(SIZE * SIZE * depth * 4);
  for (let texel = 0; texel < SIZE * SIZE * depth; texel++) {
    const x = texel % SIZE;
    const y = Math.floor(texel / SIZE) % SIZE;
    const z = Math.floor(texel / (SIZE * SIZE));
    data.set((x + y + z) % 2 === 0 ? MAGENTA : BLACK, texel * 4);
  }
  return data;
}

export function texture2DPlaceholder(): THREE.DataTexture {
  if (placeholder) return placeholder;
  const data = checkerboard(1);
  reverseRowsInPlace(data, SIZE, SIZE);
  placeholder = releasedOnUnmount(colourDataTexture(data, SIZE, SIZE, 'RGBA8'));
  placeholder.name = 'ViewportTexture placeholder';
  return placeholder;
}

export function texture3DPlaceholder(): THREE.Data3DTexture {
  return (volume ??= releasedOnUnmount(
    dataTexture3D(checkerboard(SIZE), SIZE, SIZE, SIZE, THREE.RGBAFormat)
  ));
}
