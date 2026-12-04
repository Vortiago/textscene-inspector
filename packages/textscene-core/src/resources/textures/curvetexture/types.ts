import type { Curve } from '../../curves/curve/types';
import type { EnumValue } from '../../../godot/classdb/enumNames';
import type { CurveTextureMode } from '../../../godot/scene/curveTexture';

export interface CurveTexture {
  readonly width: number;
  readonly mode: EnumValue<typeof CurveTextureMode>;
}

/** A CurveXYZTexture's curves, null where the file sets none. */
export type CurveTriple = readonly [Curve | null, Curve | null, Curve | null];
