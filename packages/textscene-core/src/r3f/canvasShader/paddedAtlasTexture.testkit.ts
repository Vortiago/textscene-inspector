import { imageSize } from '../../resources/formats/image/imagePixels';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { sameData } from '../../utils/sameData';
import { useByValue } from '../hooks/useByValue';
import { useRuntimeAtlasTexture, type RuntimeAtlas } from './paddedAtlasTexture';

type AtlasSlot = Parameters<typeof useRuntimeAtlasTexture>[0];

/** The atlas draw of a slot whose texture reports the size of its image. */
export function useAtlasDrawOfImage(
  slot: AtlasSlot,
  source: AtlasSourceModel
): ReturnType<typeof useRuntimeAtlasTexture> {
  const gridSize = useByValue(imageSize(slot.texture?.image), sameData);
  return useRuntimeAtlasTexture(slot, source, gridSize);
}

export const useAtlasOfImage = (slot: AtlasSlot, source: AtlasSourceModel): RuntimeAtlas =>
  useAtlasDrawOfImage(slot, source).texture;
