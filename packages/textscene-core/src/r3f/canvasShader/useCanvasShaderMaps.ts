import { useMemo } from 'react';
import type * as THREE from 'three';
import { DEFAULT_CANVAS_MAPS, type CanvasMaps } from '../../shaders/canvas/canvasTexture';
import type { ScopedReference } from '../../resources/reading';
import { useTexture2DRid } from '../../resources/useTexture2D';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { topDownTexture } from '../../resources/textures/topDownTexture';

interface ShaderMaps {
  readonly maps: CanvasMaps;
  /** True while a map loads or builds. `maps` holds null for it, or its last build. */
  readonly isArriving: boolean;
}

/** A CanvasTexture's whole maps, read at the diffuse uv, or Godot's defaults, and if one is still due. */
export function useCanvasShaderMaps(canvasTexture: CanvasItemTexture | undefined): ShaderMaps {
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
  return { maps, isArriving: normal.isArriving || specular.isArriving };
}

/** `padded` where the caller has the map, null for one it lacks, else `reference`, loaded or still due. */
function useMapTexture(
  reference: ScopedReference | null | undefined,
  padded: THREE.Texture | null | undefined
): { map: THREE.Texture | null; isArriving: boolean } {
  // canvas_item.cpp:1798-1823, texture_storage.cpp:767,780
  const loaded = useTexture2DRid(padded === undefined ? (reference ?? null) : null, 'plain');
  const map = padded === undefined ? loaded.texture : padded;
  return { map: map && topDownTexture(map), isArriving: loaded.isArriving };
}
