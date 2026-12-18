import { VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE } from '../godot/scene/viewportTexture.js';
import { GRADIENT_TEXTURE_MAX_SIZE } from '../godot/scene/gradientTexture.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import { propertyWrites } from '../parser/overridePropertyWrites.js';

/** Pixel dimensions of a Texture2D slot, as the `Vector2` the rect solver uses. */
export interface Texture2DSize {
  x: number;
  y: number;
}

export const NO_AREA: Texture2DSize = VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE;

/** A procedural texture reports its dimensions before its image exists. */
export function declaredTexture2DSize(
  type: string,
  properties: Readonly<Record<string, string>>
): Texture2DSize | null {
  const strip = type === 'CurveTexture' || type === 'CurveXYZTexture' || type === 'GradientTexture1D';
  const gradient = type === 'GradientTexture2D' || type === 'GradientTexture1D';
  if (!strip && !gradient && type !== 'NoiseTexture2D') return null;

  // curve_texture.cpp:52-64,195-207; gradient_texture.cpp:143-150,323-340; noise_texture_2d.cpp:242-259
  const size = strip ? { x: 256, y: 1 } : gradient ? { x: 64, y: 64 } : { x: 512, y: 512 };
  const minimum = strip && !gradient ? 32 : 1;
  const maximum = gradient ? GRADIENT_TEXTURE_MAX_SIZE : strip ? 4096 : Infinity;
  for (const [key, raw] of propertyWrites(properties)) {
    if (key !== 'width' && (strip || key !== 'height')) continue;
    const next = fileInt32Argument(raw);
    if (next !== undefined && next >= minimum && next <= maximum) size[key === 'width' ? 'x' : 'y'] = next;
  }
  return size;
}
