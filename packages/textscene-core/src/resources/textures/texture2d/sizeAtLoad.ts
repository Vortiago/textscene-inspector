import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import { narrowFloatToInt32 } from '../../../godot/variant/intReader';
import { readVariant } from '../../../godot/variant/strToVar';
import { castVariant } from '../../../godot/variant/variantCast';
import { VARIANT_TYPE } from '../../../godot/variant/variantType';
import { LOAD_OUTCOMES, TEXTURE_FILES } from '../../fileKinds';
import { imageSize } from '../../formats/image/imageSize';
import { isTexturePath } from '../../formats/image/textureProcessing';
import { IMPORTED_FILE, type Follow, type ResourceKind } from '../../reading';
import { declaredTexture2DSize, NO_AREA, type Texture2DSize } from '../../texture2DSize';
import { atlasTextureSize, decodeAtlasTexture } from '../atlastexture/decode';
import { savedImageSize } from '../image/decode';
import { IMAGE } from '../image/kind';

const NOT_A_TEXTURE = Symbol('not a Texture2D');
const ONE_PIXEL = { x: 1, y: 1 };

/** The size a setter sees, including textures the preview cannot draw. Null means the dimensions are unknown. */
export function texture2DSizeAtLoad(
  ref: string | undefined,
  follow: Follow,
  empty: Texture2DSize = NO_AREA
): Texture2DSize | null {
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

const SIZE_AT_LOAD: ResourceKind<Texture2DSize | typeof NOT_A_TEXTURE> = {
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
        const size = atlasTextureSize(atlas, sheet && { width: sheet.x, height: sheet.y });
        return size && { x: Math.trunc(size.width), y: Math.trunc(size.height) };
      }
      // placeholder_textures.cpp:35-46, placeholder_textures.h:38
      case 'PlaceholderTexture2D': {
        if (properties.size === undefined) return ONE_PIXEL;
        const parsed = readVariant(properties.size, follow.variantReading);
        if ('error' in parsed) return null;
        const size = castVariant(parsed.value, VARIANT_TYPE.VECTOR2);
        return size.type === VARIANT_TYPE.VECTOR2
          ? { x: narrowFloatToInt32(size.value[0]!), y: narrowFloatToInt32(size.value[1]!) }
          : null;
      }
      // viewport.cpp:156-160
      case 'ViewportTexture':
        return NO_AREA;
      // image_texture.cpp:74-75,122-128
      case 'ImageTexture': {
        const image = follow.read(IMAGE, properties.image).value;
        const size = image && savedImageSize(image);
        return size ? { x: size.width, y: size.height } : NO_AREA;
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
        if (!isTexturePath(address)) return null;
        const size = imageSize(follow.loaded(TEXTURE_FILES, address).value?.image);
        return size ? { x: size.width, y: size.height } : null;
      }
      default:
        return declaredTexture2DSize(type, properties);
    }
  },
};
