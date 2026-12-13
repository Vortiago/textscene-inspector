import type * as THREE from 'three';
import { colourStorage } from '../../offscreen/targetStorage.js';

/** Keep the texture's format and type in the report if three has no known sized format for it. */
export function colourFormat(texture: THREE.Texture, norm16 = false): string {
  return colourStorage(texture, norm16) ?? `format ${texture.format}, type ${texture.type}`;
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
