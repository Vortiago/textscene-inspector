import type { Rgba } from '../math/math.js';

/** The `-1` sentinel of `content_margin_<side>` (`style_box.cpp:143`). */
export const STYLE_BOX_CONTENT_MARGIN_UNSET = -1;

/** The floor of `set_aa_size`'s clamp (`style_box_flat.cpp`). */
export const STYLE_BOX_FLAT_AA_SIZE_MIN = 0.01;

/** `bg_color` (`style_box_flat.h:38`). */
export const STYLE_BOX_FLAT_DEFAULT_BG_COLOR: Rgba = { r: 0.6, g: 0.6, b: 0.6, a: 1 };

/** `shadow_color` (`style_box_flat.h:39`). */
export const STYLE_BOX_FLAT_DEFAULT_SHADOW_COLOR: Rgba = { r: 0, g: 0, b: 0, a: 0.6 };

/** `border_color` (`style_box_flat.h:40`). */
export const STYLE_BOX_FLAT_DEFAULT_BORDER_COLOR: Rgba = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
