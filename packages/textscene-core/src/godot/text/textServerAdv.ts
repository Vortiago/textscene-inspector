import { nextPowerOfTwo } from '../math/powerOfTwo';

/** The empty texels a glyph rectangle reaches past its bitmap (`rect_range`, `text_server_adv.h:187`). */
export const TEXT_SERVER_ADV_GLYPH_RECT_MARGIN = 1;

/** `ell_min_characters` (`text_server_adv.cpp:6049`). */
export const TEXT_SERVER_ADV_ELLIPSIS_MIN_CHARACTERS = 6;

// text_server_adv.cpp:871-878
/** The side of the texture that holds the glyphs of a font size, in px. */
export function fontTextureSidePx(fontSizePx: number): number {
  return Math.min(nextPowerOfTwo(Math.max(fontSizePx * 8, 256)), 1024);
}
