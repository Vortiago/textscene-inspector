import * as THREE from 'three';

/** Written only by `placeholderOf`: one texture a type, so an unset texture never breaks a batch. */
const placeholders = new Map<string, THREE.Texture>();

/** Each placeholder made so far, which the host frees from its renderers when a canvas unmounts. */
export const placeholderTextures = (): Iterable<THREE.Texture> => placeholders.values();

/** @perFrame */
export function placeholderOf(type: string): THREE.Texture {
  let held = placeholders.get(type);
  if (!held) placeholders.set(type, (held = newPlaceholder(type)));
  return held;
}

function newPlaceholder(type: string): THREE.Texture {
  if (type === 'texture3D') return new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  if (type === 'texture2DArray') return new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  if (type === 'textureCube') return new THREE.CubeTexture();
  if (type === 'utexture2D') return integerPlaceholder(new Uint32Array(4), THREE.UnsignedIntType, 'RGBA32UI');
  if (type === 'itexture2D') return integerPlaceholder(new Int32Array(4), THREE.IntType, 'RGBA32I');
  return new THREE.DataTexture(new Uint8Array(4), 1, 1);
}

/** A texel of zeros, which an integer sampler reads until its texture is bound. */
function integerPlaceholder(
  zeros: Uint32Array | Int32Array,
  type: THREE.TextureDataType,
  internalFormat: THREE.PixelFormatGPU
): THREE.DataTexture {
  const placeholder = new THREE.DataTexture(zeros, 1, 1, THREE.RGBAIntegerFormat, type);
  placeholder.internalFormat = internalFormat;
  // three binds a float texture for one never uploaded, and an integer sampler of it fails the draw.
  placeholder.needsUpdate = true;
  return placeholder;
}
