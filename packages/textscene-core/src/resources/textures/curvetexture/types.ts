import type { Curve } from '../../curves/curve/types';

/** `CurveTexture::TextureMode` (`curve_texture.h:39`). */
export const CurveTextureMode = { RGB: 0, RED: 1 } as const;

export interface CurveTexture {
  readonly width: number;
  readonly mode: (typeof CurveTextureMode)[keyof typeof CurveTextureMode];
}

/** A CurveXYZTexture's curves, null where the file sets none. */
export type CurveTriple = readonly [Curve | null, Curve | null, Curve | null];
