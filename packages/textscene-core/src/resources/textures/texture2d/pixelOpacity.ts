import { perObject } from '@textscene/utils/perObject';
import { alphaBitmapBit, createAlphaBitmap, type AlphaBitmap } from '../../../godot/scene/alphaBitmap.js';
import { ABSENT_ATLAS_EXTENT } from '../../../godot/scene/atlasTexture.js';
import { clamp } from '../../../godot/math/math.js';
import { byteOf } from '../../../godot/project/image.js';
import type { ImageSize } from '../../formats/image/imageSize';
import { readImagePixels } from '../../formats/image/imagePixels';
import { atlasTextureSize } from '../atlastexture/decode';
import { decodeImage, savedImageSize } from '../image/decode';
import type { SavedImage } from '../image/kind';
import type { Read } from '../../reading';
import type { AtlasTextureData } from '../atlastexture/types';
import type { Texture2D } from './types';

/** A null size has no CPU size here, so the caller keeps its rect. Unreadable pixels are opaque. */
export interface PixelOpacity {
  readonly size: ImageSize | null;
  readonly isOpaque: (x: number, y: number) => boolean;
}

const OPAQUE_EVERYWHERE = (): boolean => true;
const UNSIZED: PixelOpacity = { size: null, isOpaque: OPAQUE_EVERYWHERE };
/** A CanvasTexture with no diffuse texture (canvas_item.cpp:1880-1901). */
const BLANK: PixelOpacity = { size: { width: 1, height: 1 }, isOpaque: () => false };
const ABSENT_ATLAS_SIZE: ImageSize = { width: ABSENT_ATLAS_EXTENT, height: ABSENT_ATLAS_EXTENT };

/** The decoded image the loader holds for a texture file, or undefined while it holds none. */
export type FileImageOf = (path: string) => unknown;

export function pixelOpacityOf(texture: Texture2D, fileImageOf: FileImageOf): PixelOpacity {
  switch (texture.form) {
    case 'image':
      return imageOpacity(texture.image);
    case 'file':
      return fileOpacity(fileImageOf(texture.path));
    case 'atlas':
      return atlasOpacity(texture.atlas, texture.sheet, fileImageOf);
    case 'canvas':
      return canvasOpacity(texture.diffuse, fileImageOf);
    default:
      // An AnimatedTexture's frame is not known here. The rest keep texture.cpp:52.
      return UNSIZED;
  }
}

/** `CompressedTexture2D::is_pixel_opaque` (compressed_texture.cpp:248-280): its alpha bitmap. */
function fileOpacity(image: unknown): PixelOpacity {
  const bitmap = typeof image === 'object' && image !== null ? fileBitmapOf(image) : null;
  if (!bitmap) return UNSIZED;
  return {
    size: { width: bitmap.width, height: bitmap.height },
    isOpaque: clampedOpacity(bitmap),
  };
}

/** compressed_texture.cpp:273 and image_texture.cpp:187: a pixel past the bitmap reads its edge. */
function clampedOpacity(bitmap: AlphaBitmap): PixelOpacity['isOpaque'] {
  return (x, y) => alphaBitmapBit(bitmap, clamp(x, 0, bitmap.width - 1), clamp(y, 0, bitmap.height - 1));
}

/** One bitmap per decoded image, as `alpha_cache`: a click reads the pixels again only after a reload. */
const fileBitmapOf = perObject((image: object): AlphaBitmap | null => {
  const pixels = readImagePixels(image);
  return pixels
    ? createAlphaBitmap(pixels.width, pixels.height, (texel) => pixels.data[texel * 4 + 3]!)
    : null;
});

/** image_texture.cpp:163-192, where `aw` is `w`, so `x * aw / w` is `x`. */
function imageOpacity(image: SavedImage): PixelOpacity {
  const size = savedImageSize(image) ?? { width: 0, height: 0 };
  const bitmap = alphaBitmapOf(image);
  if (!bitmap) return { size, isOpaque: OPAQUE_EVERYWHERE };
  return {
    size,
    isOpaque: clampedOpacity(bitmap),
  };
}

/** One bitmap per image, as `alpha_cache` (image_texture.cpp:163-166). Null for an image not decoded. */
const alphaBitmapOf = perObject((image: SavedImage): AlphaBitmap | null => {
  const decoded = decodeImage(image);
  return decoded && createAlphaBitmap(decoded.width, decoded.height, alphaByteOf(decoded.data));
});

/** The alpha byte `Image::convert` to LA8 keeps: a float format holds alpha as 0 to 1. */
function alphaByteOf(data: Uint8Array | Float32Array): (texel: number) => number {
  return data instanceof Float32Array
    ? (texel) => byteOf(data[texel * 4 + 3]!)
    : (texel) => data[texel * 4 + 3]!;
}

/** `AtlasTexture::is_pixel_opaque` (atlas_texture.cpp:226-243). */
function atlasOpacity(
  atlas: AtlasTextureData,
  sheetRead: Read<Texture2D>,
  fileImageOf: FileImageOf
): PixelOpacity {
  // A sheet still loading has no size yet, unlike an absent one, which Godot reports as 1.
  if (sheetRead.status === 'pending') {
    return { size: atlasTextureSize(atlas, null), isOpaque: OPAQUE_EVERYWHERE };
  }
  if (sheetRead.status !== 'loaded') {
    return { size: atlasTextureSize(atlas, ABSENT_ATLAS_SIZE), isOpaque: OPAQUE_EVERYWHERE };
  }
  const sheet = pixelOpacityOf(sheetRead.value, fileImageOf);
  const { region, margin } = atlas;
  return {
    size: atlasTextureSize(atlas, sheet.size),
    isOpaque: (px, py) => {
      const x = Math.trunc(px + region.x - margin.x);
      const y = Math.trunc(py + region.y - margin.y);
      if (sheet.size && (x < 0 || x >= sheet.size.width || y < 0 || y >= sheet.size.height)) return false;
      return sheet.isOpaque(x, y);
    },
  };
}

/** A CanvasTexture answers its diffuse texture's size and opacity (canvas_item.cpp:1880-1901). */
function canvasOpacity(diffuse: Read<Texture2D>, fileImageOf: FileImageOf): PixelOpacity {
  if (diffuse.status === 'pending') return UNSIZED;
  return diffuse.status === 'loaded' ? pixelOpacityOf(diffuse.value, fileImageOf) : BLANK;
}
