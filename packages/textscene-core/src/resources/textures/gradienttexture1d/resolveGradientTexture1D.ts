import type * as THREE from 'three';
import { rasterizedTexture, type ProceduralTextureResolution } from '../rasterizedTexture';
import type { GradientTexture1DSource } from '../texture2d/types';
import { rasterizeGradientTexture1D } from './build';

/** Null with no gradient, for which the texture gets no image. */
export function gradientTexture1D(
  source: GradientTexture1DSource
): ProceduralTextureResolution<THREE.DataTexture> | null {
  const { texture, gradient } = source;
  if (!gradient) return null;
  return rasterizedTexture(source, 'GradientTexture1D', () => rasterizeGradientTexture1D(texture, gradient));
}
