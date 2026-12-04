import type * as THREE from 'three';
import { channelToByte } from '../../../utils/colorSpace';
import { colourDataTexture } from '../colourDataTexture';
import { sampleGradientColor } from '../gradienttexture2d/sample';
import type { Gradient } from '../gradienttexture2d/types';
import type { GradientTexture1D } from './types';

/** `GradientTexture1D::_update` (`gradient_texture.cpp:89`). */
export function rasterizeGradientTexture1D(
  { width, useHdr }: GradientTexture1D,
  gradient: Gradient
): THREE.DataTexture {
  const texels = useHdr ? new Float32Array(width * 4) : new Uint8Array(width * 4);
  const store = useHdr ? Math.fround : channelToByte;
  for (let x = 0; x < width; x++) {
    const { r, g, b, a } = sampleGradientColor(gradient, Math.fround(x / (width - 1)));
    texels.set([store(r), store(g), store(b), store(a)], x * 4);
  }
  return colourDataTexture(texels, width, 1, useHdr ? 'RGBAFloat' : 'RGBA8');
}
