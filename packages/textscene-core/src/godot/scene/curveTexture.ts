import { enumNamesByValue, relabelEnumNames } from '../classdb/enumNames.js';

/** `CurveTexture::TextureMode` (`curve_texture.h:39-42`), each member without `TEXTURE_MODE_`. */
export const CurveTextureMode = { RGB: 0, RED: 1 } as const;

/** Each texture mode's Godot name by the integer a `.tscn` stores, as a validator names it. */
export const CURVE_TEXTURE_TEXTURE_MODE_NAMES = relabelEnumNames(
  enumNamesByValue(CurveTextureMode),
  (name) => `TEXTURE_MODE_${name}`
);

/** `_width = 256` (`curve_texture.h:47`). */
export const CURVE_TEXTURE_DEFAULT_WIDTH = 256;
