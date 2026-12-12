/**
 * The sRGB transfer function, in one place. Godot authors every material colour in sRGB and
 * converts on upload, so albedo and emission share one curve. The ColorPicker's normalisation goes
 * to linear and back in Godot's float steps, so that pair lands on the byte it left.
 */

import { linearChannelToSRGBF32, sRGBChannelToLinearF32 } from '../godot/math/colorTransfer';
import type { Rgba } from '../godot/math/math';

/**
 * Godot's `Color::srgb_to_linear` (`core/math/color.h:192-198`) for one channel, unclamped: Godot's
 * HDR picker writes channels above 1, and the extrapolating `pow` keeps an HDR emission colour
 * bright enough to cross the glow bright-pass.
 */
export function sRGBChannelToLinear(c: number): number {
  if (c < 0.04045) return c / 12.92;
  return Math.pow((c + 0.055) / 1.055, 2.4);
}

/** `Color::srgb_to_linear` of a whole colour in float steps: {@link sRGBChannelToLinearF32} on r, g and b. Alpha stays. */
export function sRGBColorToLinearF32(color: Rgba): Rgba {
  return {
    r: sRGBChannelToLinearF32(color.r),
    g: sRGBChannelToLinearF32(color.g),
    b: sRGBChannelToLinearF32(color.b),
    a: color.a,
  };
}

/** `Color::linear_to_srgb` of a whole colour in float steps: {@link linearChannelToSRGBF32} on r, g and b. Alpha stays. */
export function linearColorToSRGBF32(color: Rgba): Rgba {
  return {
    r: linearChannelToSRGBF32(color.r),
    g: linearChannelToSRGBF32(color.g),
    b: linearChannelToSRGBF32(color.b),
    a: color.a,
  };
}

/**
 * `sRGBChannelToLinear` over an RGB triple.
 * @perFrame
 */
export function sRGBToLinearRGB(r: number, g: number, b: number): [number, number, number] {
  return [sRGBChannelToLinear(r), sRGBChannelToLinear(g), sRGBChannelToLinear(b)];
}

/**
 * Godot's `Color::get_r8()` (`core/math/color.h:228`): a 0..1 channel rounded to 8 bit, clamped
 * to 0..255. The product is a float, so 0.9 lands on 229.5 and rounds up, where a double gives
 * 229.49999 and rounds down. It lives here, not per rasteriser, since pixels are compared
 * against the engine's.
 */
export function channelToByte(channel: number): number {
  return Math.min(255, Math.max(0, Math.round(Math.fround(Math.fround(channel) * 255))));
}
