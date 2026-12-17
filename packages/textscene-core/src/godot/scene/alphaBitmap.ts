/** The default threshold of `create_from_image_alpha` (bit_map.cpp:708). */
const BITMAP_ALPHA_THRESHOLD = 0.1;

/** A `BitMap`: one bit per texel, row by row (bit_map.cpp:61-67). */
export interface AlphaBitmap {
  readonly width: number;
  readonly height: number;
  readonly bits: Uint8Array;
}

/** `BitMap::create_from_image_alpha` (bit_map.cpp:50-68): a texel is set above the threshold. */
export function createAlphaBitmap(
  width: number,
  height: number,
  alphaByteAt: (texel: number) => number
): AlphaBitmap {
  const bits = new Uint8Array(Math.ceil((width * height) / 8));
  for (let i = 0; i < width * height; i++) {
    if (alphaByteAt(i) / 255 > BITMAP_ALPHA_THRESHOLD) bits[i >> 3]! |= 1 << (i & 7);
  }
  return { width, height, bits };
}

/** `BitMap::get_bit` (bit_map.cpp:141), for a texel inside the bitmap. */
export function alphaBitmapBit({ width, bits }: AlphaBitmap, x: number, y: number): boolean {
  const i = y * width + x;
  return (bits[i >> 3]! & (1 << (i & 7))) !== 0;
}
