import { useMemo } from 'react';
import type * as THREE from 'three';
import { DEFAULT_CANVAS_MAPS, type CanvasMaps } from '../../shaders/canvas/canvasTexture';
import type { ScopedReference } from '../../resources/reading';
import { useTexture2DRid } from '../../resources/useTexture2D';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { topDownTexture } from '../../resources/textures/topDownTexture';

/** Each map that loads or builds for the first time, so `CanvasMaps` holds null for it. */
export interface LackingMaps {
  readonly normal: boolean;
  readonly specular: boolean;
}

/** A CanvasTexture's whole maps, read at the diffuse uv, or Godot's defaults, and those still due. */
export function useCanvasShaderMaps(canvasTexture: CanvasItemTexture | undefined): {
  maps: CanvasMaps;
  lacking: LackingMaps;
} {
  const slot = canvasTexture?.slot;
  const padded = canvasTexture?.paddedMaps;
  const normal = useMapTexture(slot?.normalTexture, padded?.normal);
  const specular = useMapTexture(slot?.specularTexture, padded?.specular);
  const { r, g, b } = slot?.texture.specularColor ?? DEFAULT_CANVAS_MAPS.specularShininess;
  const a = slot?.texture.specularShininess;
  const maps = useMemo(
    () =>
      a === undefined
        ? DEFAULT_CANVAS_MAPS
        : { normal: normal.map, specular: specular.map, specularShininess: { r, g, b, a } },
    [normal.map, specular.map, r, g, b, a]
  );
  const lacking = useMemo(
    () => ({ normal: normal.isLacking, specular: specular.isLacking }),
    [normal.isLacking, specular.isLacking]
  );
  return { maps, lacking };
}

/** `padded` where the caller has the map, null for one it lacks, else `reference`, loaded or still due. */
function useMapTexture(
  reference: ScopedReference | null | undefined,
  padded: THREE.Texture | null | undefined
): { map: THREE.Texture | null; isLacking: boolean } {
  // canvas_item.cpp:1798-1823, texture_storage.cpp:767,780
  const loaded = useTexture2DRid(padded === undefined ? (reference ?? null) : null, 'plain');
  const map = padded === undefined ? loaded.texture : padded;
  return { map: map && topDownTexture(map), isLacking: !map && loaded.isArriving };
}
