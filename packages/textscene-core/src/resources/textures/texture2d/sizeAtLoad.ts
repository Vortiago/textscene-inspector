import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import { readVariant } from '../../../godot/variant/strToVar';
import { VARIANT_TYPE } from '../../../godot/variant/variantType';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import { LOAD_OUTCOMES, TEXTURE_FILES } from '../../fileKinds';
import { literalPathOf } from '../../SubResourceResolver';
import { imageSize } from '../../formats/image/imageSize';
import { isTexturePath } from '../../formats/image/textureProcessing';
import { IMPORTED_FILE, type Follow, type ResourceKind } from '../../reading';
import { NO_AREA, type Texture2DSize } from '../../texture2DSize';
import { atlasTextureSize, decodeAtlasTexture } from '../atlastexture/decode';
import { savedImageSize } from '../image/decode';
import { IMAGE } from '../image/kind';
import { TextureSizeChoices, type SizeAtLoad } from './textureSizeChoices';
import { additionalTexture2DSizeAtLoad } from './additionalSizeAtLoad';

const UNKNOWN_IMAGE_SIZE = Symbol('unknown image dimensions');
const NOT_A_TEXTURE = Symbol('not a Texture2D');
const ONE_PIXEL = { x: 1, y: 1 };

/** Null means the host cannot determine the dimensions at load time. */
export function texture2DSizeAtLoad(
  ref: string | undefined,
  follow: Follow,
  empty: Texture2DSize = NO_AREA
): SizeAtLoad {
  const read = follow.read(SIZE_AT_LOAD, ref);
  if (read.status === 'loaded') return read.value === NOT_A_TEXTURE ? empty : read.value;
  if (read.status === 'pending') return null;
  if (read.status === 'none' || read.reason === 'wrong-type') return empty;
  // A file can have a known object class before the host supplies its pixel dimensions.
  if (!ref) return empty;
  const parsed = readVariant(ref, follow.variantReading);
  const type =
    'value' in parsed && parsed.value.type === VARIANT_TYPE.OBJECT && parsed.value.resource?.className;
  return type && !descendsFromClass(type, 'Texture2D') ? empty : null;
}

function browserImageSize(follow: Follow, address: string): Texture2DSize | null {
  if (!isTexturePath(address)) return null;
  const size = imageSize(follow.loaded(TEXTURE_FILES, address).value?.image);
  return size ? { x: size.width, y: size.height } : null;
}

function compressedFileSize(raw: string, follow: Follow): Texture2DSize | null | undefined {
  if (raw === '') return undefined;
  const outcome = follow.loaded(LOAD_OUTCOMES, literalPathOf(raw)).value;
  if (!outcome) return null;
  if (outcome.isFailed) return undefined;
  if (outcome.resourceType && outcome.resourceType !== 'CompressedTexture2D') return undefined;
  return outcome.textureSize ?? null;
}

const IMAGE_SIZE: ResourceKind<Texture2DSize | typeof UNKNOWN_IMAGE_SIZE> = {
  name: 'Image size at load',
  accepts: (type) => type === IMPORTED_FILE || IMAGE.accepts(type),
  decode(held, follow) {
    if (held.type === IMPORTED_FILE) {
      if (!held.address) return null;
      const outcome = follow.loaded(LOAD_OUTCOMES, held.address).value;
      if (!outcome || outcome.isFailed || outcome.resourceType !== 'Image') return null;
      return browserImageSize(follow, held.address) ?? UNKNOWN_IMAGE_SIZE;
    }
    const saved = IMAGE.decode(held, follow);
    const size = saved && savedImageSize(saved);
    return size && { x: size.width, y: size.height };
  },
};

const SIZE_AT_LOAD: ResourceKind<Texture2DSize | TextureSizeChoices | typeof NOT_A_TEXTURE> = {
  name: 'Texture2D size at load',
  accepts: (type) => type === IMPORTED_FILE || descendsFromClass(type, 'Texture2D'),
  decode({ type, properties, address }, follow) {
    switch (type) {
      // canvas_item.cpp:1880-1892, atlas_texture.cpp:33-52
      case 'CanvasTexture':
        return texture2DSizeAtLoad(properties.diffuse_texture, follow, ONE_PIXEL);
      case 'AtlasTexture': {
        const atlas = decodeAtlasTexture(properties);
        const own = atlasTextureSize(atlas, null);
        if (own) return { x: Math.trunc(own.width), y: Math.trunc(own.height) };
        const sheet = texture2DSizeAtLoad(properties.atlas, follow, ONE_PIXEL);
        if (!sheet) return null;
        const fromSheet = (pixels: Texture2DSize): Texture2DSize => {
          const size = atlasTextureSize(atlas, { width: pixels.x, height: pixels.y })!;
          return { x: Math.trunc(size.width), y: Math.trunc(size.height) };
        };
        return sheet instanceof TextureSizeChoices
          ? new TextureSizeChoices(sheet.sizes.map(fromSheet))
          : fromSheet(sheet);
      }
      // viewport.cpp:156-160
      case 'ViewportTexture':
        return NO_AREA;
      // image_texture.cpp:66-75,122-128
      case 'ImageTexture': {
        let size: Texture2DSize | null = NO_AREA;
        for (const [key, value] of propertyWrites(properties)) {
          if (key !== 'image') continue;
          const image = follow.read(IMAGE_SIZE, value).value;
          if (image !== null) size = image === UNKNOWN_IMAGE_SIZE ? null : image;
        }
        return size;
      }
      case IMPORTED_FILE: {
        if (!address) return null;
        const outcome = follow.loaded(LOAD_OUTCOMES, address).value;
        if (
          outcome?.isFailed ||
          (outcome?.resourceType && !descendsFromClass(outcome.resourceType, 'Texture2D'))
        )
          return NOT_A_TEXTURE;
        if (outcome?.textureSize) return outcome.textureSize;
        return browserImageSize(follow, address);
      }
      default:
        return additionalTexture2DSizeAtLoad(
          type,
          properties,
          (ref, empty = ONE_PIXEL) => texture2DSizeAtLoad(ref, follow, empty),
          (path) => compressedFileSize(path, follow),
          follow.variantReading
        );
    }
  },
};

export const KNOWN_TEXTURE_2D_SIZE: ResourceKind<Texture2DSize> = {
  name: 'Known Texture2D size at load',
  accepts: SIZE_AT_LOAD.accepts,
  decode(held, follow) {
    const size = SIZE_AT_LOAD.decode(held, follow);
    return size && size !== NOT_A_TEXTURE && !(size instanceof TextureSizeChoices) ? size : null;
  },
};
