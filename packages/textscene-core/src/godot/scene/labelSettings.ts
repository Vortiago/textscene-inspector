import type { Rgba } from '../math/math.js';
import type { Vector2 } from '../math/vector.js';

/** `font_color` (`label_settings.h:59`). */
export const LABEL_SETTINGS_DEFAULT_FONT_COLOR: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** `outline_color` (`label_settings.h:62`). */
export const LABEL_SETTINGS_DEFAULT_OUTLINE_COLOR: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** `shadow_color`, transparent, so a Label draws no shadow until this is set (`label_settings.h:65`). */
export const LABEL_SETTINGS_DEFAULT_SHADOW_COLOR: Rgba = { r: 0, g: 0, b: 0, a: 0 };

/** The `shadow_offset` and the offset of each stacked shadow (`label_settings.h:66` and `:48`). */
export const LABEL_SETTINGS_DEFAULT_SHADOW_OFFSET: Vector2 = { x: 1, y: 1 };
