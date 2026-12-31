/**
 * Cuts the cell of a decoded `AtlasTexture` out of its sheet as its own texture, so a region from
 * a scene and from a file shares one crop and cache.
 */

import type * as THREE from 'three';
import { proceduralTexture, proceduralTextureKey } from '../proceduralTextureCache';
import { imageSize } from '../../formats/image/imagePixels';
import { atlasTextureLayout } from './decode';
import { rasterizeAtlasTexture } from './build';
import { isLiveTarget, liveTargetCrop } from '../../../r3f/liveTargets';
import { ownFormatInput } from '../../../r3f/textureAtlas/godotImage';
import { pinColorSpace } from '../textureView';
import type { AtlasTextureData, AtlasTextureRead } from './types';

/**
 * A cropped cell, shared between the readers that cut it alike: a caller never disposes it. A cell
 * of a loaded sheet stays while a reader pins `key`, and a cell of a live target while a reader
 * holds `texture` (`holdUntilReleased`), where `key` is null. `useTexture2D` does both.
 */
interface AtlasTextureResolution {
  texture: THREE.Texture;
  key: string | null;
}

/** Live targets refill the crop after each render. A failed read leaves nothing cached. */
export function resolveAtlasTexture(
  atlas: AtlasTextureData,
  sheet: THREE.Texture | null,
  sampling: AtlasTextureRead = 'crop'
): AtlasTextureResolution | null {
  if (!sheet) return null;
  const layout = atlasTextureLayout(atlas, imageSize(sheet.image) ?? null, sampling);
  if (!layout) return null;
  if (isLiveTarget(sheet)) {
    // Pinned, as the sheet is: R3F reasserts `SRGBColorSpace` on a `map` every commit.
    const crop = pinColorSpace(liveTargetCrop(sheet, layout), sheet.colorSpace as THREE.ColorSpace);
    return { texture: crop, key: null };
  }

  // A mapped CanvasTexture can give the same crop a new decoded wrapper on every save.
  const input = ownFormatInput(sheet);
  const cacheId = `AtlasTexture@${JSON.stringify(layout)}`;
  const texture = proceduralTexture(input, cacheId, () => rasterizeAtlasTexture(sheet, layout));
  return texture ? { texture, key: proceduralTextureKey(input, cacheId) } : null;
}
