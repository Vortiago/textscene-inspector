import * as THREE from 'three';

const COLOUR_CHANNELS: Readonly<Record<number, string>> = {
  [THREE.RedFormat]: 'R',
  [THREE.RGFormat]: 'RG',
  [THREE.RGBFormat]: 'RGB',
  [THREE.RGBAFormat]: 'RGBA',
};

const INTEGER_CHANNELS: Readonly<Record<number, string>> = {
  [THREE.RedIntegerFormat]: 'R',
  [THREE.RGIntegerFormat]: 'RG',
  [THREE.RGBIntegerFormat]: 'RGB',
  [THREE.RGBAIntegerFormat]: 'RGBA',
};

const INTEGER_TYPE: Readonly<Record<number, string>> = {
  [THREE.UnsignedByteType]: '8UI',
  [THREE.ByteType]: '8I',
  [THREE.UnsignedShortType]: '16UI',
  [THREE.ShortType]: '16I',
  [THREE.UnsignedIntType]: '32UI',
  [THREE.IntType]: '32I',
};

/** The storage choice of WebGLTextures.getInternalFormat in three r187. */
export function colourStorage(
  { internalFormat, format, type, colorSpace, normalized }: THREE.Texture,
  norm16 = false
): string | null {
  if (internalFormat) return internalFormat;
  const integer = INTEGER_CHANNELS[format];
  if (integer && INTEGER_TYPE[type]) return integer + INTEGER_TYPE[type];
  const channels = COLOUR_CHANNELS[format];
  if (channels) {
    if (normalized && norm16 && type === THREE.UnsignedShortType) return channels + '16';
    if (normalized && norm16 && type === THREE.ShortType) return channels + '16_SNORM';
    if (format === THREE.RGBFormat) {
      if (type === THREE.UnsignedInt101111Type) return 'R11F_G11F_B10F';
      if (type === THREE.UnsignedInt5999Type) return 'RGB9_E5';
      return 'RGB';
    }
    if (format === THREE.RGBAFormat) {
      if (type === THREE.UnsignedShort4444Type) return 'RGBA4';
      if (type === THREE.UnsignedShort5551Type) return 'RGB5_A1';
    }
    if (type === THREE.FloatType) return channels + '32F';
    if (type === THREE.HalfFloatType) return channels + '16F';
    if (type === THREE.UnsignedByteType)
      return format === THREE.RGBAFormat &&
        THREE.ColorManagement.getTransfer(colorSpace) === THREE.SRGBTransfer
        ? 'SRGB8_ALPHA8'
        : channels + '8';
  }
  return null;
}

/** Depth without a texture uses a renderbuffer, as in WebGLTextures.getInternalDepthFormat. */
export function depthStorage(target: THREE.WebGLRenderTarget): THREE.PixelFormatGPU {
  const texture = target.depthTexture;
  const stencil = texture ? texture.format === THREE.DepthStencilFormat : target.stencilBuffer;
  if (stencil) return texture?.type === THREE.FloatType ? 'DEPTH32F_STENCIL8' : 'DEPTH24_STENCIL8';
  if (texture?.type === THREE.FloatType) return 'DEPTH_COMPONENT32F';
  if (texture?.type === THREE.UnsignedShortType) return 'DEPTH_COMPONENT16';
  return 'DEPTH_COMPONENT24';
}
