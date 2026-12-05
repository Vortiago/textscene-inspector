import { fullImageLevels, IMAGE_MAX_PIXELS } from '../../../godot/project/image';
import type { Vector2 } from '../../../godot/math/vector';

export const DDS_HEADER_BYTES = 148;

// texture_loader_dds.cpp:39-139, dds_enums.h:91-128
const DXGI_UNCOMPRESSED = new Set([
  2, 6, 10, 11, 12, 16, 24, 28, 29, 34, 35, 36, 41, 49, 54, 56, 57, 61, 65, 67, 85, 86, 87, 115,
]);
const DXGI_BLOCK_8 = new Set([71, 72, 80]);
const DXGI_BLOCK_16 = new Set([74, 75, 77, 78, 83, 95, 96, 98, 99]);

// texture_loader_dds.cpp:617-668. Rows are bit depth and the masks the loader compares, in RGBA order.
const RGB_MASKS = [
  [24, 0xff0000, 0xff00, 0xff],
  [24, 0xff, 0xff00, 0xff0000],
  [16, 0xf800, 0x7e0, 0x1f],
  [8, 0xe0, 0x1c, 0x3],
  [32, 0xff0000, 0xff00, 0xff],
  [32, 0xff, 0xff00, 0xff0000],
];
const RGBA_MASKS = [
  [32, 0xff0000, 0xff00, 0xff, 0xff000000],
  [32, 0xff, 0xff00, 0xff0000, 0xff000000],
  [16, 0x7c00, 0x3e0, 0x1f, 0x8000],
  [32, 0x3ff00000, 0xffc00, 0x3ff, 0xc0000000],
  [32, 0x3ff, 0xffc00, 0x3ff00000, 0xc0000000],
  [16, 0xf00, 0xf0, 0xf, 0xf000],
  [16, 0xe0, 0x1c, 0x3, 0xff00],
];

type HeaderWord = (offset: number) => number;

function hasChannelLayout(word: HeaderWord): boolean {
  const flags = word(80);
  const bits = word(88);
  const red = word(92);
  const alpha = word(104);
  if (flags & 0x40) {
    const layouts = flags & 1 ? RGBA_MASKS : RGB_MASKS;
    if (layouts.some((layout) => layout.every((mask, i) => word(88 + 4 * i) === mask))) return true;
    if (bits === 32 && red === 0xffff && word(96) === 0xffff0000) return true;
  } else if (flags & 2 && bits === 8 && alpha === 0xff) return true;
  return hasLuminanceLayout(word);
}

function hasLuminanceLayout(word: HeaderWord): boolean {
  // texture_loader_dds.cpp:663-683 accepts luminance even without its format flag.
  const bits = word(88);
  const red = word(92);
  const alpha = word(104);
  if (word(80) & 1)
    return (bits === 16 && red === 0xff && alpha === 0xff00) || (bits === 8 && red === 0xf && alpha === 0xf0);
  return (bits === 8 && red === 0xff) || (bits === 16 && red === 0xffff);
}

const DX10 = 0x30315844;

function formatBlockBytes(word: HeaderWord): number | null {
  if (!(word(80) & 4)) return hasChannelLayout(word) ? 0 : null;
  const code = word(84);
  if (code === DX10) {
    const format = word(128);
    if (DXGI_BLOCK_8.has(format)) return 8;
    if (DXGI_BLOCK_16.has(format)) return 16;
    return DXGI_UNCOMPRESSED.has(format) || hasLuminanceLayout(word) ? 0 : null;
  }
  if (code === 36 || (code >= 111 && code <= 116)) return 0;
  const fourCC = String.fromCharCode(code & 255, (code >>> 8) & 255, (code >>> 16) & 255, code >>> 24);
  if (['DXT1', 'ATI1', 'BC4U'].includes(fourCC)) return 8;
  if (['DXT2', 'DXT3', 'DXT4', 'DXT5', 'ATI2', 'BC5U', 'A2XY'].includes(fourCC)) return 16;
  return null;
}

function blockCount(extent: number): number {
  // texture_loader_dds.cpp:149-162
  return Math.max(1, Math.ceil((extent + (extent % 4)) / 4));
}

function mipBlocks(width: number, height: number, levels: number): number {
  let blocks = 0;
  for (let level = 0; level < levels; level++) {
    blocks += Math.ceil(width / 4) * Math.ceil(height / 4);
    width = Math.max(1, Math.floor(width / 2));
    height = Math.max(1, Math.floor(height / 2));
  }
  return blocks;
}

function fitsImage(width: number, height: number, levels: number, compressed: boolean): boolean {
  // image.h:69-71, image.cpp:2413-2431
  if (!width || !height || Math.max(width, height) > 2 ** 24 || width * height > IMAGE_MAX_PIXELS)
    return false;
  const expected = levels > 1 ? fullImageLevels(width, height) : 1;
  if (!compressed || (width % 4 === 0 && height % 4 === 0)) return levels === expected;
  if (levels > expected) return false;
  // texture_loader_dds.cpp:149-180 grows uneven block extents before halving subsequent levels.
  return mipBlocks(width + (width % 4), height + (height % 4), levels) === mipBlocks(width, height, expected);
}

/** @canonical The native texture class selected from the DDS header (texture_loader_dds.cpp:420-475). */
export function ddsResourceHeader(
  bytes: ArrayBuffer
): { resourceType: string; textureSize?: Vector2 } | null {
  // file_access.cpp:328-331 initializes a partially read word with zeroes.
  const header = new Uint8Array(DDS_HEADER_BYTES);
  header.set(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, DDS_HEADER_BYTES)));
  const view = new DataView(header.buffer);
  const word: HeaderWord = (offset) => view.getUint32(offset, true);
  if (word(0) !== 0x20534444 || word(4) !== 124) return null;
  const blockBytes = formatBlockBytes(word);
  if (blockBytes === null) return null;
  const width = word(16);
  const height = word(12);
  if (blockBytes > 0) {
    const pitch = word(8) & 0x80000 ? blockCount(width) * blockCount(height) * blockBytes : 0;
    if (word(20) !== pitch) return null;
  }

  // texture_loader_dds.cpp:534-543,592-608
  const caps = word(112);
  const cube = (caps & 0x200) !== 0;
  const dx10 = (word(80) & 4) !== 0 && word(84) === DX10;
  const array = dx10 && word(140) > 1;
  if ((!cube && caps & 0x200000) || (dx10 && word(132) === 4))
    return word(24) ? { resourceType: 'ImageTexture3D' } : null;
  if (cube) return { resourceType: array ? 'CubemapArray' : 'Cubemap' };
  if (array) return { resourceType: 'Texture2DArray' };
  const levels = word(8) & 0x20000 ? Math.max(1, word(28)) : 1;
  return fitsImage(width, height, levels, blockBytes > 0)
    ? { resourceType: 'ImageTexture', textureSize: { x: width, y: height } }
    : null;
}
