/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { hsvToRgb } from '../../../../godot/math/color';
import type { Rgba } from '../../../../godot/math/math';
import { COLOR_PICKER_HUE_STOP_COUNT, COLOR_PICKER_HUE_TEXELS } from '../../../../godot/scene/colorPicker';
import {
  GradientColorSpace,
  GradientInterpolationMode,
  GradientTexture2DFill,
  GradientTexture2DRepeat,
} from '../../../../godot/scene/gradientTexture';
import type { Gradient, GradientTexture2D } from '../../../../resources/textures/gradienttexture2d/types';

/** A gradient texture that `draw_texture_rect` stretches over one quad. */
export interface GradientRaster {
  texture: GradientTexture2D;
  gradient: Gradient;
}

/** A linear `Gradient` of `colors`, evenly spaced, that blends in `space`. */
export function evenGradient(colors: readonly Rgba[], space: Gradient['interpolationColorSpace']): Gradient {
  return {
    stops: colors.map((color, i) => ({ offset: Math.fround(i / (colors.length - 1)), color })),
    interpolationMode: GradientInterpolationMode.LINEAR,
    interpolationColorSpace: space,
  };
}

const LINE_FILL = {
  fill: GradientTexture2DFill.LINEAR,
  fillFrom: { x: 0, y: 0 },
  repeat: GradientTexture2DRepeat.NONE,
  useHdr: false,
};

/** One row of a horizontal gradient texture: each other row holds the same texels. */
export function gradientRow(width: number): GradientTexture2D {
  return { ...LINE_FILL, width, height: 1, fillTo: { x: 1, y: 0 } };
}

// default_theme.cpp:1104-1128
const COLOR_HUE_GRADIENT = evenGradient(
  Array.from({ length: COLOR_PICKER_HUE_STOP_COUNT }, (_, i) => ({
    ...hsvToRgb(i / (COLOR_PICKER_HUE_STOP_COUNT - 1), 1, 1),
    a: 1,
  })),
  GradientColorSpace.SRGB
);

/** The `color_hue` icon. */
export const COLOR_HUE_ROW: GradientRaster = {
  texture: gradientRow(COLOR_PICKER_HUE_TEXELS),
  gradient: COLOR_HUE_GRADIENT,
};

/** The `color_hue` icon, transposed as `hue_slider` draws it. */
export const COLOR_HUE_COLUMN: GradientRaster = {
  texture: { ...LINE_FILL, width: 1, height: COLOR_PICKER_HUE_TEXELS, fillTo: { x: 0, y: 1 } },
  gradient: COLOR_HUE_GRADIENT,
};
