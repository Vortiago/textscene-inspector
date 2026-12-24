import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import { valueOfSceneValue, type SceneValue } from '../variant.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { isEqualApprox } from '../../godot/math/math.js';

/** A String passes as text, and a StringName as a Variant. */
export function nameOf(value: SceneValue | null): string {
  if (typeof value === 'string') return value;
  return typeof value === 'object' && value !== null ? nameOfVariant(valueOfSceneValue(value)) : '';
}

/** The text of a String or a StringName, empty for any other type. */
export function nameOfVariant(value: VariantValue): string {
  return value.type === T.STRING_NAME || value.type === T.STRING ? value.value : '';
}

/** A stored number, else `fallback` where the node stores none. */
export function numberOf(value: SceneValue | null, fallback: number): number {
  if (typeof value === 'number') return value;
  const read = typeof value === 'object' && value !== null ? valueOfSceneValue(value) : null;
  return read?.type === T.INT || read?.type === T.FLOAT ? read.value : fallback;
}

/**
 * `std::signbit`: a negative speed, or a negative zero, plays backwards.
 * @perFrame
 */
export function isBackward(speed: number): boolean {
  return speed < 0 || Object.is(speed, -0);
}

/**
 * `Animation::is_less_or_equal_approx` (animation.h:562).
 * @perFrame
 */
export function isAtOrBefore(a: number, b: number): boolean {
  return a < b || isEqualApprox(a, b);
}

/**
 * `Animation::is_greater_or_equal_approx`.
 * @perFrame
 */
export function isAtOrAfter(a: number, b: number): boolean {
  return a > b || isEqualApprox(a, b);
}

/**
 * `Animation::is_greater_approx`.
 * @perFrame
 */
export function isAfter(a: number, b: number): boolean {
  return a > b && !isEqualApprox(a, b);
}
