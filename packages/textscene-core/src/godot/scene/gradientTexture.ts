/** Godot 4.6.3's Gradient and gradient texture facts a scene's properties carry. */

import type { Rgba } from '../math/math.js';

/**
 * The largest axis a gradient texture's size setters accept. `GradientTexture2D::set_width` and
 * `set_height` refuse outside 1 to 16384 with `ERR_FAIL_COND_MSG` (`gradient_texture.cpp:324`,
 * `:335`), as `GradientTexture1D::set_width` does (`:144`).
 */
export const GRADIENT_TEXTURE_MAX_SIZE = 16384;

/** `Gradient::InterpolationMode` (`scene/resources/gradient.h:42-46`), each member without `GRADIENT_INTERPOLATE_`. */
export const GradientInterpolationMode = {
  LINEAR: 0,
  CONSTANT: 1,
  CUBIC: 2,
} as const;

/** `Gradient::ColorSpace` (`scene/resources/gradient.h:48-52`), each member without `GRADIENT_COLOR_SPACE_`. */
export const GradientColorSpace = {
  SRGB: 0,
  LINEAR_SRGB: 1,
  OKLAB: 2,
} as const;

/** `GradientTexture2D::Fill` (`scene/resources/gradient_texture.h:77-81`), each member without `FILL_`. */
export const GradientTexture2DFill = {
  LINEAR: 0,
  RADIAL: 1,
  SQUARE: 2,
} as const;

/** `GradientTexture2D::Repeat` (`gradient_texture.h:82-86`), as `REPEAT_NONE`, `REPEAT` and `REPEAT_MIRROR`. */
export const GradientTexture2DRepeat = {
  NONE: 0,
  REPEAT: 1,
  MIRROR: 2,
} as const;

/** `width = 256` (`gradient_texture.h:43`). */
export const GRADIENT_TEXTURE_1D_DEFAULT_WIDTH = 256;

/** `width = 64` and `height = 64` (`gradient_texture.h:92-93`). */
export const GRADIENT_TEXTURE_2D_DEFAULT_SIZE = 64;

interface GradientPoint {
  offset: number;
  color: Rgba;
}

/** A `Point` that `resize` adds: offset 0 and `Color()` (`gradient.h:54-56`). */
export const GRADIENT_ADDED_POINT: GradientPoint = { offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } };

/** `Gradient::Gradient()` (`gradient.cpp:35-42`). */
export const GRADIENT_DEFAULT_POINTS: readonly GradientPoint[] = [
  { offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
  { offset: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
];
