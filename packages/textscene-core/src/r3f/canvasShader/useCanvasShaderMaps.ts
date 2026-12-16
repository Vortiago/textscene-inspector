import { useMemo } from 'react';
import type * as THREE from 'three';
import { DEFAULT_CANVAS_MAPS, type CanvasMaps } from '../../shaders/canvas/canvasTexture';
import { useTexture2DRid } from '../../resources/useTexture2D';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { topDownTexture } from '../../resources/textures/topDownTexture';

/** A CanvasTexture's whole maps, which the shader reads at the diffuse uv, or Godot's defaults. */
export function useCanvasShaderMaps(canvasTexture: CanvasItemTexture | undefined): CanvasMaps {
  const slot = canvasTexture?.slot;
  // canvas_item.cpp:1798-1823, texture_storage.cpp:767,780
  const normal = topDownOrNull(useTexture2DRid(slot?.normalTexture ?? null, 'plain').texture);
  const specular = topDownOrNull(useTexture2DRid(slot?.specularTexture ?? null, 'plain').texture);
  const { r, g, b } = slot?.texture.specularColor ?? DEFAULT_CANVAS_MAPS.specularShininess;
  const a = slot?.texture.specularShininess;
  return useMemo(
    () => (a === undefined ? DEFAULT_CANVAS_MAPS : { normal, specular, specularShininess: { r, g, b, a } }),
    [normal, specular, r, g, b, a]
  );
}

const topDownOrNull = (texture: THREE.Texture | null) => texture && topDownTexture(texture);
