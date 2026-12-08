/**
 * Godot's `Image`: the pixel ceiling it allocates under, and how it turns a byte into a float channel
 * and back.
 */

/**
 * `Image::MAX_PIXELS` (`core/io/image.h:71`), 16384². `Image::initialize_data` refuses a larger
 * image with `ERR_FAIL_COND_MSG` (`core/io/image.cpp:2421`) and leaves it empty.
 */
export const IMAGE_MAX_PIXELS = 268435456;

/** Full levels including the base, down to 1×1 (image.cpp:1885-1938). */
export function fullImageLevels(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height))) + 1;
}

/** A byte as `Image::get_pixel` reads it: divided in double precision, stored as a float32. */
export function channelOf(byte: number): number {
  return Math.fround(byte / 255);
}

/**
 * A channel as `Image::_set_color_at_ofs` writes it (`core/io/image.cpp:3555`): clamped, then
 * truncated.
 * @perFrame
 */
export function byteOf(channel: number): number {
  return Math.trunc(Math.min(255, Math.max(0, channel * 255)));
}

/** A texel with alpha at or above this is a source of replacement colour (`image.cpp` `fix_alpha_edges`). */
export const IMAGE_FIX_ALPHA_EDGES_ALPHA_THRESHOLD = 20;

/** `const int max_radius = 4` (`image.cpp` `fix_alpha_edges`). */
export const IMAGE_FIX_ALPHA_EDGES_MAX_RADIUS = 4;
