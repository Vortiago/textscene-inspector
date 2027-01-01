import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { ImageSize } from '../../resources/formats/image/imageSize';
import type { ScopedReference } from '../../resources/reading';
import { sameLayout } from '../../resources/tileset/paddedAtlas';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { HOLD_TEXTURE, type HoldableTexture } from '../../resources/textures/textureHold';
import { useTexture2D } from '../../resources/useTexture2D';
import { sameData } from '../../utils/sameData';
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

/** `TileSetAtlasSource::get_runtime_texture`, the last one while a map builds, or null with none to show. */
export function useRuntimeCanvasTexture(
  drawn: CanvasItemTextureResult,
  source: AtlasSourceModel,
  layerSampler: CanvasItemTextureSampler
): RuntimeCanvasTexture | null {
  const built = useBuiltCanvasTexture(drawn, source, layerSampler);
  const last = useRef<ShownRuntime | null>(null);
  const runtime =
    built ?? (last.current && fitsDraw(last.current, drawn, source) ? last.current.runtime : null);
  useEffect(() => {
    last.current = runtime && { runtime, source, drawn };
  });
  useHeldTexture(runtime?.texture);
  useHeldTexture(runtime?.canvasTexture?.paddedMaps?.normal);
  useHeldTexture(runtime?.canvasTexture?.paddedMaps?.specular);
  return runtime;
}

/** What a run showed last, and the diffuse and source it placed its cells by. */
interface ShownRuntime {
  readonly runtime: RuntimeCanvasTexture;
  readonly source: AtlasSourceModel;
  readonly drawn: CanvasItemTextureResult;
}

function fitsDraw(last: ShownRuntime, drawn: CanvasItemTextureResult, source: AtlasSourceModel): boolean {
  return (
    sameDiffuse(last.drawn, drawn) &&
    sameData(last.drawn.size, drawn.size) &&
    last.source.usesTexturePadding === source.usesTexturePadding &&
    sameLayout(last.source, source)
  );
}

/** A CanvasTexture that wraps the same image has another owner, and a rebuilt image is another texture. */
function sameDiffuse(a: CanvasItemTextureResult, b: CanvasItemTextureResult): boolean {
  return a.textureOwner === b.textureOwner || a.texture === b.texture;
}

/** Keeps a replaced copy alive while the run still draws it. */
function useHeldTexture(texture: HoldableTexture | null | undefined): void {
  useEffect(() => texture?.[HOLD_TEXTURE]?.(), [texture]);
}

/** The runtime texture, or null while a texture it needs is not here. */
function useBuiltCanvasTexture(
  drawn: CanvasItemTextureResult,
  source: AtlasSourceModel,
  layerSampler: CanvasItemTextureSampler
): RuntimeCanvasTexture | null {
  const pads = source.usesTexturePadding;
  // tile_set.cpp:5693
  const isImageOnly = pads && drawn.canvasTexture?.slot.atlas !== undefined;
  const canvasTexture = isImageOnly ? undefined : drawn.canvasTexture;
  const maps = pads ? canvasTexture?.slot : undefined;
  const { texture: diffuse, drawKey } = useRuntimeAtlasTexture(drawn, source, drawn.size);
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

const isBuilt = (copy: RuntimeAtlas | null): copy is THREE.Texture | null => typeof copy !== 'string';

/** The padded copy of a CanvasTexture's map, or null where Godot holds none and binds its default. */
function usePaddedMap(
  map: ScopedReference | null,
  source: AtlasSourceModel,
  gridSize: ImageSize | undefined
): RuntimeAtlas | null {
  const slot = useTexture2D(map, 'plain', undefined, {
    drawBase: false,
    samplePlaceholderSheet: true,
    sampling: 'image',
  });
  // canvas_item.cpp:1802,1816
  const isRefused = !!slot.canvasTexture && !slot.canvasTexture.atlas;
  const { texture } = useRuntimeAtlasTexture(slot, source, isRefused ? undefined : gridSize);
  return !isRefused && (slot.texture || slot.isArriving) ? texture : null;
}
