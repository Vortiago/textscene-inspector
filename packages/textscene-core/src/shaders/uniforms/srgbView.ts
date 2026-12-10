import type { Texture } from 'three';

/** In `userData`, so every copy carries it. */
const HAS_NO_SRGB_VIEW = 'textsceneHasNoSrgbView';

/** Marks `texture` as held in a format with no sRGB view, and returns it. */
export function markNoSrgbView<T extends Texture>(texture: T): T {
  texture.userData[HAS_NO_SRGB_VIEW] = true;
  return texture;
}

/** A `source_color` sampler reads the sRGB view only where it exists (`material_storage.cpp:1073`). */
export const hasSrgbView = (texture: Texture): boolean => texture.userData[HAS_NO_SRGB_VIEW] !== true;
