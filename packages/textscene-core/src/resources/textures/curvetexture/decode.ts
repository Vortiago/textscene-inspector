import { enumOr, settableIntOr, type SetterRange } from '../../../parser/valueParsers';
import { CurveTextureMode } from '../../../godot/scene/curveTexture';
import type { CurveTexture } from './types';

/** `_width = 256` (`curve_texture.h:47`, `:88`). */
const DEFAULT_WIDTH = 256;

/** `set_width` refuses a width outside 32 to 4096 (`curve_texture.cpp:53`, `:196`), below its hint. */
export const CURVE_TEXTURE_WIDTH_RANGE: SetterRange = { min: 32, max: 4096 };

export function curveTextureWidth(properties: Readonly<Record<string, string>>, className: string): number {
  return settableIntOr(properties.width, DEFAULT_WIDTH, CURVE_TEXTURE_WIDTH_RANGE, `${className}.width`);
}

export function decodeCurveTexture(properties: Readonly<Record<string, string>>): CurveTexture {
  return {
    width: curveTextureWidth(properties, 'CurveTexture'),
    mode: enumOr(
      properties.texture_mode,
      CurveTextureMode.RGB,
      [CurveTextureMode.RGB, CurveTextureMode.RED],
      'CurveTexture.texture_mode'
    ),
  };
}
