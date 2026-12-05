import { narrowFloatToInt32 } from '../../../godot/variant/intReader';
import { readVariant } from '../../../godot/variant/strToVar';
import { SECTION_READING } from '../../../godot/variant/tagReader';
import { castVariant } from '../../../godot/variant/variantCast';
import { fileInt32Argument } from '../../../godot/variant/variantParser';
import { VARIANT_TYPE } from '../../../godot/variant/variantType';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import { declaredTexture2DSize, NO_AREA, type Texture2DSize } from '../../texture2DSize';
import { dpiSizeAtLoad } from './dpiSizeAtLoad';

type Properties = Readonly<Record<string, string>>;
type CompressedFileSize = (path: string) => Texture2DSize | null | undefined;
type NestedSize = (ref: string | undefined, empty?: Texture2DSize) => Texture2DSize | null;

function vectorSize(raw: string): Texture2DSize | null {
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return null;
  const size = castVariant(parsed.value, VARIANT_TYPE.VECTOR2);
  return size.type === VARIANT_TYPE.VECTOR2 ? { x: size.value[0]!, y: size.value[1]! } : null;
}

function authoredSize(type: string, properties: Properties): Texture2DSize | null {
  // mesh_texture.cpp:35-40,59-61; external_texture.cpp:48-55,69-75; placeholder_textures.cpp:35-46
  const external = type === 'ExternalTexture';
  const key = type === 'MeshTexture' ? 'image_size' : 'size';
  let size = external ? { x: 256, y: 256 } : type === 'PlaceholderTexture2D' ? { x: 1, y: 1 } : NO_AREA;
  for (const [name, raw] of propertyWrites(properties)) {
    if (name !== key) continue;
    const next = vectorSize(raw);
    if (!next) return null;
    if (!external || (next.x > 0 && next.y > 0)) size = next;
  }
  return { x: narrowFloatToInt32(size.x), y: narrowFloatToInt32(size.y) };
}

function animatedSize(properties: Properties, nestedSize: NestedSize): Texture2DSize | null {
  // animated_texture.cpp:89-108,132-138,177-194, animated_texture.h:43,56-57
  let count = 1;
  let current = 0;
  for (const [key, raw] of propertyWrites(properties)) {
    if (key !== 'frames' && key !== 'current_frame') continue;
    const next = fileInt32Argument(raw);
    if (next === undefined) continue;
    if (key === 'frames' && next >= 1 && next <= 256) count = next;
    if (key === 'current_frame' && next >= 0 && next < count) current = next;
  }
  return nestedSize(properties[`frame_${current}/texture`], { x: 1, y: 1 });
}

function portableSize(properties: Properties): Texture2DSize {
  let size = NO_AREA;
  for (const [key, raw] of propertyWrites(properties)) {
    if (key !== '_data') continue;
    const parsed = readVariant(raw, SECTION_READING);
    if ('error' in parsed) continue;
    const data = castVariant(parsed.value, VARIANT_TYPE.PACKED_BYTE_ARRAY);
    if (data.type !== VARIANT_TYPE.PACKED_BYTE_ARRAY || data.value.length < 20) continue;
    // portable_compressed_texture.cpp:55-74,252-258 sets the size before decompressing the payload.
    const header = new DataView(Uint8Array.from(data.value.slice(12, 20)).buffer);
    size = {
      x: narrowFloatToInt32(Math.fround(header.getUint32(0, true))),
      y: narrowFloatToInt32(Math.fround(header.getUint32(4, true))),
    };
  }
  return size;
}

function compressedSize(properties: Properties, fileSize: CompressedFileSize): Texture2DSize | null {
  // compressed_texture.cpp:36-51,158-206
  let size: Texture2DSize | null = NO_AREA;
  for (const [key, raw] of propertyWrites(properties)) {
    if (key !== 'load_path') continue;
    const parsed = readVariant(raw, SECTION_READING);
    if ('error' in parsed) return null;
    const path = castVariant(parsed.value, VARIANT_TYPE.STRING);
    if (path.type !== VARIANT_TYPE.STRING || !path.value) continue;
    const next = fileSize(path.value);
    if (next !== undefined) size = next;
  }
  return size;
}

export function additionalTexture2DSizeAtLoad(
  type: string,
  properties: Properties,
  nestedSize: NestedSize,
  fileSize: CompressedFileSize
): Texture2DSize | null {
  switch (type) {
    case 'MeshTexture':
    case 'ExternalTexture':
    case 'PlaceholderTexture2D':
      return authoredSize(type, properties);
    case 'AnimatedTexture':
      return animatedSize(properties, nestedSize);
    case 'PortableCompressedTexture2D':
      return portableSize(properties);
    case 'CompressedTexture2D':
      return compressedSize(properties, fileSize);
    case 'Texture2DRD':
      // texture_rd.cpp:45-51,75-102. Scene text carries no live RenderingDevice texture.
      return NO_AREA;
    case 'CameraTexture':
      // camera_texture.cpp:57-73, camera_texture.h:42
      return properties.camera_feed_id && fileInt32Argument(properties.camera_feed_id) ? null : NO_AREA;
    case 'DPITexture':
      return dpiSizeAtLoad(properties);
    default:
      return declaredTexture2DSize(type, properties);
  }
}
