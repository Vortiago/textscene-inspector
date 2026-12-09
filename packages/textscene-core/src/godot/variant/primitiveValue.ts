import { VARIANT_TYPE as T } from './variantType.js';
import type { VariantValue } from './variantValue.js';

/**
 * The Godot value of a boolean, a number or a string: a whole number is an int, as GDScript reads `1`.
 * @canonical The Godot value of a JavaScript primitive
 * @perFrame
 */
export function variantValueOfPrimitive(value: boolean | number | string): VariantValue {
  if (typeof value === 'boolean') return { type: T.BOOL, value };
  if (typeof value === 'number') return { type: Number.isInteger(value) ? T.INT : T.FLOAT, value };
  return { type: T.STRING, value };
}
