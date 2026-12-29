import { useMemo } from 'react';
import type * as THREE from 'three';
import type { ImageSize } from '../../resources/formats/image/imageSize';
import type { ScopedReference } from '../../resources/reading';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { texture2DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import { useTexture2D } from '../../resources/useTexture2D';
import type { CanvasItemTexture, CanvasItemTextureResult } from '../canvasItemTexture';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { useRuntimeAtlasTexture, type RuntimeAtlas } from './paddedAtlasTexture';

/** What a tile run of an atlas source binds, and which regions its cells sample. */
export interface RuntimeCanvasTexture {
  readonly texture: THREE.Texture;
  readonly canvasTexture: CanvasItemTexture | undefined;
  readonly sampler: CanvasItemTextureSampler;
  /** A copy that cannot be built: the run samples each texture at its unpadded regions. */
  readonly isUnreadable: boolean;
  /** Changes when a draw can keep none of its last sheet. */
  readonly drawKey: number;
}

/** `TileSetAtlasSource::get_runtime_texture`, or null while a texture it needs is not here. */
export function useRuntimeCanvasTexture(
  drawn: CanvasItemTextureResult,
  source: AtlasSourceModel,
  layerSampler: CanvasItemTextureSampler
): RuntimeCanvasTexture | null {
  const pads = source.usesTexturePadding;
  // tile_set.cpp:5693
  const isImageOnly = pads && drawn.canvasTexture?.slot.atlas !== undefined;
  const canvasTexture = isImageOnly ? undefined : drawn.canvasTexture;
  const maps = pads ? canvasTexture?.slot : undefined;
  const { texture: diffuse, drawKey } = useRuntimeAtlasTexture(drawn, source);
  const normal = usePaddedMap(maps?.normalTexture ?? null, source, drawn.size);
  const specular = usePaddedMap(maps?.specularTexture ?? null, source, drawn.size);
  const paddedTexture = useMemo(
    () =>
      canvasTexture && isBuilt(normal) && isBuilt(specular)
        ? { ...canvasTexture, paddedMaps: { normal, specular } }
        : undefined,
    [canvasTexture, normal, specular]
  );
  const sampler = canvasTexture ? drawn.sampler : layerSampler;
  // The three share one uv, so one copy the previewer cannot build leaves all of them unpadded.
  const isUnreadable = [diffuse, normal, specular].includes('unreadable');
  if (!pads || isUnreadable) {
    const { texture } = drawn;
    return texture && { texture, canvasTexture, sampler, isUnreadable, drawKey };
  }
  if (!isBuilt(diffuse) || !isBuilt(normal) || !isBuilt(specular)) return null;
  return { texture: diffuse, canvasTexture: paddedTexture, sampler, isUnreadable, drawKey };
}

/** A map to build no copy of: Godot refuses it, or its diffuse has no size yet and so no grid. */
const NO_COPY = { texture: null };

const isBuilt = (copy: RuntimeAtlas | null): copy is THREE.Texture | null => typeof copy !== 'string';

/** The padded copy of a CanvasTexture's map, or null where Godot holds none and binds its default. */
function usePaddedMap(
  map: ScopedReference | null,
  source: AtlasSourceModel,
  diffuseSize: ImageSize | undefined
): RuntimeAtlas | null {
  const slot = useTexture2D(map, 'plain', undefined, { drawBase: false, samplePlaceholderSheet: true });
  // canvas_item.cpp:1802,1816
  const isRefused = !!slot.canvasTexture && !slot.canvasTexture.atlas;
  const copied = diffuseSize && !isRefused ? slot : NO_COPY;
  const { texture } = useRuntimeAtlasTexture(copied, source, diffuseSize);
  if (!map || slot.missing || isRefused) return null;
  // tile_set.cpp:5626-5629, image_texture.cpp:130-136
  return slot.texture || slot.isArriving ? texture : texture2DPlaceholder();
}
