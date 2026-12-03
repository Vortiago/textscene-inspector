import { settableIntOr, type SetterRange } from '../../../parser/valueParsers';
import { GRADIENT_TEXTURE_MAX_SIZE } from '../../../godot/scene/gradientTexture';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import type { GradientTexture1D } from './types';

/** `width = 256` (`gradient_texture.h:43`). */
const DEFAULT_WIDTH = 256;

/** `set_width` refuses a width outside 1 to 16384 (`gradient_texture.cpp:144`). */
const WIDTH_RANGE: SetterRange = { min: 1, max: GRADIENT_TEXTURE_MAX_SIZE };

export function decodeGradientTexture1D(properties: Readonly<Record<string, string>>): GradientTexture1D {
  return {
    width: settableIntOr(properties.width, DEFAULT_WIDTH, WIDTH_RANGE, 'GradientTexture1D.width'),
    useHdr: boolSlotValue(properties.use_hdr) === true,
  };
}
