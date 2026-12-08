import { fullImageLevels, IMAGE_MAX_PIXELS } from '../../../godot/project/image';
import type { Vector2 } from '../../../godot/math/vector';

export const KTX_HEADER_BYTES = 104;

// texture_loader_ktx.cpp:128-278
const GL_FORMATS = new Set([
  0x1909, 0x190a, 0x8051, 0x8054, 0x8056, 0x8058, 0x805b, 0x8229, 0x822a, 0x822b, 0x822c, 0x822d, 0x822e,
  0x822f, 0x8230, 0x8232, 0x8234, 0x823a, 0x83f0, 0x83f1, 0x83f2, 0x83f3, 0x8814, 0x8815, 0x881a, 0x881b,
  0x8c3d, 0x8c41, 0x8c43, 0x8d62, 0x8d64, 0x8d76, 0x8d77, 0x8dbb, 0x8dbd, 0x8e8c, 0x8e8f, 0x9270, 0x9272,
  0x9274, 0x9278, 0x93b0, 0x93b7, 0x93d0, 0x93d7,
]);

// texture_loader_ktx.cpp:507-533, KTX1 uncompressed rows are padded to four bytes.
const BYTE_ROWS = new Set([0x1909, 0x8229, 0x8232, 0x8051, 0x8c41]);
const SHORT_ROWS = new Set([0x190a, 0x822b, 0x8056, 0x8d62, 0x822d, 0x881b, 0x822a, 0x8054, 0x8234, 0x8d77]);

// texture_loader_ktx.cpp:280-498. Vulkan format zero selects Basis transcoding.
const VK_FORMATS = new Set([
  0, 2, 4, 9, 13, 16, 20, 27, 29, 41, 43, 70, 74, 76, 77, 81, 83, 84, 88, 90, 91, 95, 97, 100, 103, 106, 109,
  123, 131, 133, 135, 137, 139, 141, 143, 144, 145, 147, 151, 153, 155, 157, 158, 171, 172,
]);

/** @canonical The dimensions of a native 2D KTX texture (texture_loader_ktx.cpp:98-123,577-582). */
export function ktxResourceHeader(bytes: ArrayBuffer): { resourceType: string; textureSize: Vector2 } | null {
  if (bytes.byteLength < 68) return null;
  const view = new DataView(bytes);
  if (view.getUint32(0) !== 0xab4b5458 || view.getUint32(8) !== 0x0d0a1a0a) return null;
  const version = view.getUint32(4);
  const first = version === 0x203131bb;
  if (!first && (version !== 0x203230bb || bytes.byteLength < KTX_HEADER_BYTES)) return null;
  const endian = view.getUint32(12);
  if (first && endian !== 0x01020304 && endian !== 0x04030201) return null;
  const word = (offset: number) => view.getUint32(offset, !first || endian === 0x01020304);
  const format = word(first ? 28 : 12);
  if (!(first ? GL_FORMATS : VK_FORMATS).has(format)) return null;
  const base = first ? 36 : 20;
  const width = word(base);
  const height = word(base + 4);
  if (!width || !height || width * height > IMAGE_MAX_PIXELS) return null;
  if (word(base + 8) || word(base + 12) || word(base + 16) !== 1) return null;
  const levels = Math.max(1, word(base + 20));
  const full = fullImageLevels(width, height);
  if (levels > full) return null;
  const rowAlignment = first ? (BYTE_ROWS.has(format) ? 4 : SHORT_ROWS.has(format) ? 2 : 1) : 1;
  if (width % rowAlignment !== 0) return null;
  if (levels > 1 && levels < full) {
    // texture_loader_ktx.cpp:526-532 keeps only the base when a later row needs padding.
    let padded = false;
    for (let level = 1; level < levels; level++) {
      if (Math.max(1, Math.floor(width / 2 ** level)) % rowAlignment !== 0) {
        padded = true;
        break;
      }
    }
    if (!padded) return null;
  }
  return { resourceType: 'ImageTexture', textureSize: { x: width, y: height } };
}
