import { enumOr, settableIntOr } from '../../../parser/valueParsers';
import { CurveTextureMode } from '../../../godot/scene/curveTexture';
import type { CurveTexture } from './types';
import { CURVE_TEXTURE_DEFAULT_WIDTH } from '../../../godot/scene/curveTexture.js';
import { CURVE_TEXTURE_WIDTH_RANGE } from '../../../godot/scene/curveTextureWidth.js';

export function curveTextureWidth(properties: Readonly<Record<string, string>>, className: string): number {
  return settableIntOr(
    properties.width,
    CURVE_TEXTURE_DEFAULT_WIDTH,
    CURVE_TEXTURE_WIDTH_RANGE,
    `${className}.width`
  );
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
