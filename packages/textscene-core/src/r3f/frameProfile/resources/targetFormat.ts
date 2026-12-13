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
export function colourFormat(
  { internalFormat, format, type, colorSpace, normalized }: THREE.Texture,
  norm16 = false
): string {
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
  return `format ${format}, type ${type}`;
}

/** Depth without a texture uses a renderbuffer, as in WebGLTextures.getInternalDepthFormat. */
export function depthFormat(target: THREE.WebGLRenderTarget): string {
  const texture = target.depthTexture;
  const stencil = texture ? texture.format === THREE.DepthStencilFormat : target.stencilBuffer;
  if (stencil) return texture?.type === THREE.FloatType ? 'DEPTH32F_STENCIL8' : 'DEPTH24_STENCIL8';
  if (texture?.type === THREE.FloatType) return 'DEPTH_COMPONENT32F';
  if (texture?.type === THREE.UnsignedShortType) return 'DEPTH_COMPONENT16';
  return 'DEPTH_COMPONENT24';
}

// Budget 24-bit depth as one word and float depth plus stencil as two words.
const FIXED_BYTES: Readonly<Record<string, number>> = {
  DEPTH_COMPONENT16: 2,
  DEPTH_COMPONENT24: 4,
  DEPTH_COMPONENT32F: 4,
  DEPTH24_STENCIL8: 4,
  DEPTH32F_STENCIL8: 8,
  SRGB8_ALPHA8: 4,
  RGB10_A2: 4,
  RGB10_A2UI: 4,
  R11F_G11F_B10F: 4,
  RGB9_E5: 4,
  RGB565: 2,
  RGB5_A1: 2,
  RGBA4: 2,
};

export function storageBytes(format: string, texels: number): number | null {
  const channels = /^(R|RG|RGB|RGBA)(8|16|32)(?:F|I|UI|_SNORM)?$/.exec(format);
  if (channels) return texels * channels[1]!.length * (Number(channels[2]) / 8);
  return Object.hasOwn(FIXED_BYTES, format) ? texels * FIXED_BYTES[format]! : null;
}
