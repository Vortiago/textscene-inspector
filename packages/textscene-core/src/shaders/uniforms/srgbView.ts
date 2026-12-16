import { RedFormat, type Texture } from 'three';

/** In `userData`, so every copy carries it. */
const HAS_NO_SRGB_VIEW = 'textsceneHasNoSrgbView';
export const GODOT_FORMAT = 'textsceneGodotFormat';

/** @perFrame */
export const isLuminanceVolume = (texture: Texture): boolean =>
  texture.format === RedFormat && 'isData3DTexture' in texture && texture.userData[GODOT_FORMAT] === 'Lum8';

/**
 * @canonical Key a volume read by its channel format and Godot's L8 swizzle.
 * @perFrame
 */
export const volumeFormatKey = (texture: Texture): number =>
  2 * texture.format + Number(isLuminanceVolume(texture));

/** Marks `texture` as held in a format with no sRGB view, and returns it. */
export function markNoSrgbView<T extends Texture>(texture: T): T {
  texture.userData[HAS_NO_SRGB_VIEW] = true;
  return texture;
}

/** A `source_color` sampler reads the sRGB view only where it exists (`material_storage.cpp:1073`). */
export const hasSrgbView = (texture: Texture): boolean => texture.userData[HAS_NO_SRGB_VIEW] !== true;
