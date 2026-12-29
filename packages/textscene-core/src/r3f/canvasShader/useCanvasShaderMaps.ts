import { useMemo } from 'react';
import type * as THREE from 'three';
import { DEFAULT_CANVAS_MAPS, type CanvasMaps } from '../../shaders/canvas/canvasTexture';
import type { ScopedReference } from '../../resources/reading';
import { useTexture2DRid } from '../../resources/useTexture2D';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { topDownTexture } from '../../resources/textures/topDownTexture';

/** A CanvasTexture's whole maps, which the shader reads at the diffuse uv, or Godot's defaults. */
export function useCanvasShaderMaps(canvasTexture: CanvasItemTexture | undefined): CanvasMaps {
  const slot = canvasTexture?.slot;
  const padded = canvasTexture?.paddedMaps;
  const normal = useMapTexture(slot?.normalTexture, padded?.normal);
  const specular = useMapTexture(slot?.specularTexture, padded?.specular);
  const { r, g, b } = slot?.texture.specularColor ?? DEFAULT_CANVAS_MAPS.specularShininess;
  const a = slot?.texture.specularShininess;
  return useMemo(
    () => (a === undefined ? DEFAULT_CANVAS_MAPS : { normal, specular, specularShininess: { r, g, b, a } }),
    [normal, specular, r, g, b, a]
  );
}

/** `padded` where the caller has the map ready, null for one it lacks, else the loaded `reference`. */
function useMapTexture(
  reference: ScopedReference | null | undefined,
  padded: THREE.Texture | null | undefined
): THREE.Texture | null {
  // canvas_item.cpp:1798-1823, texture_storage.cpp:767,780
  const loaded = useTexture2DRid(padded === undefined ? (reference ?? null) : null, 'plain').texture;
  const map = padded === undefined ? loaded : padded;
  return map && topDownTexture(map);
}
