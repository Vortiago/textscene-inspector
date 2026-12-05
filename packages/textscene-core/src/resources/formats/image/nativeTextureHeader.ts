import type { Vector2 } from '../../../godot/math/vector';
import { DDS_HEADER_BYTES, ddsResourceHeader } from './ddsResourceClass';
import { KTX_HEADER_BYTES, ktxResourceHeader } from './ktxResourceHeader';
import type { NATIVE_TEXTURE_EXTENSIONS } from './extensions';

interface NativeTextureHeader {
  readonly resourceType: string;
  readonly textureSize?: Vector2;
}

interface HeaderReader {
  readonly bytes: number;
  readonly hintBase: string;
  readonly read: (bytes: ArrayBuffer) => NativeTextureHeader | null;
}

// compressed_texture.cpp:46-65,137-157,200-206
function compressedTextureHeader(bytes: ArrayBuffer): NativeTextureHeader | null {
  if (bytes.byteLength < 52) return null;
  const view = new DataView(bytes);
  if (view.getUint32(0) !== 0x47535432 || view.getUint32(4, true) > 1 || view.getUint32(36, true) > 3)
    return null;
  return {
    resourceType: 'CompressedTexture2D',
    textureSize: { x: view.getInt32(8, true), y: view.getInt32(12, true) },
  };
}

const KTX: HeaderReader = { bytes: KTX_HEADER_BYTES, hintBase: 'Texture2D', read: ktxResourceHeader };

export const NATIVE_TEXTURE_HEADERS: Readonly<
  Record<(typeof NATIVE_TEXTURE_EXTENSIONS)[number], HeaderReader>
> = {
  '.dds': { bytes: DDS_HEADER_BYTES, hintBase: 'Texture', read: ddsResourceHeader },
  '.ktx': KTX,
  '.ktx2': KTX,
  '.ctex': { bytes: 52, hintBase: 'CompressedTexture2D', read: compressedTextureHeader },
};
