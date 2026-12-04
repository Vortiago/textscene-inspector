import type * as THREE from 'three';
import { rasterizedTexture, type ProceduralTextureResolution } from '../rasterizedTexture';
import type { CurveTextureSource, CurveXYZTextureSource } from '../texture2d/types';
import { rasterizeCurveTexture, rasterizeCurveXYZTexture } from './build';

export function curveTexture(
  source: CurveTextureSource
): ProceduralTextureResolution<THREE.DataTexture> | null {
  return rasterizedTexture(source, 'CurveTexture', () => rasterizeCurveTexture(source.texture, source.curve));
}

export function curveXYZTexture(
  source: CurveXYZTextureSource
): ProceduralTextureResolution<THREE.DataTexture> | null {
  return rasterizedTexture(source, 'CurveXYZTexture', () =>
    rasterizeCurveXYZTexture(source.width, source.curves)
  );
}
