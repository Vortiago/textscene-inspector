import { basisOfTransform3D, type Transform3D } from '../math/transform3d.js';
import { VARIANT_TYPE } from './variantType.js';
import type { VariantValue } from './variantValue.js';
import { varToStr } from './varToStr.js';

/**
 * The basis by rows, then the origin, as `Transform3D(…)` lists them.
 * @canonical A Transform3D as a Variant
 */
export function transform3DVariant(transform: Transform3D): VariantValue {
  const { x, y, z } = transform.origin;
  return { type: VARIANT_TYPE.TRANSFORM3D, value: [...basisOfTransform3D(transform), x, y, z] };
}

/** @canonical The text a scene file stores for a Transform3D */
export function transform3DText(transform: Transform3D): string {
  return varToStr(transform3DVariant(transform));
}
