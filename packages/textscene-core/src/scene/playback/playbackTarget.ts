import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import { valueOfSceneValue, type SceneValue } from '../variant.js';
import type { MethodTarget } from '../portedMethod.js';

/** A ported method is called only on a node, so its live path is never the root window's. */
export function playerPath(target: MethodTarget): string {
  return target.livePath!;
}

/** A String passes as text, and a StringName as a Variant. */
export function nameOf(value: SceneValue | null): string {
  if (typeof value === 'string') return value;
  const read = typeof value === 'object' && value !== null ? valueOfSceneValue(value) : null;
  return read?.type === T.STRING_NAME || read?.type === T.STRING ? read.value : '';
}

/** A stored number, else `fallback` where the node stores none. */
export function numberOf(value: SceneValue | null, fallback: number): number {
  if (typeof value === 'number') return value;
  const read = typeof value === 'object' && value !== null ? valueOfSceneValue(value) : null;
  return read?.type === T.INT || read?.type === T.FLOAT ? read.value : fallback;
}

/** `std::signbit`: a negative speed, or a negative zero, plays backwards. */
export function isBackward(speed: number): boolean {
  return speed < 0 || Object.is(speed, -0);
}

// math_defs.h:50
const CMP_EPSILON = 0.00001;

/** `Math::is_equal_approx` (math_funcs.h:529). */
export function isEqualApprox(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) < Math.max(CMP_EPSILON * Math.abs(a), CMP_EPSILON);
}

/** `Animation::is_less_or_equal_approx` (animation.h:562). */
export function isAtOrBefore(a: number, b: number): boolean {
  return a < b || isEqualApprox(a, b);
}

/** `Animation::is_greater_or_equal_approx`. */
export function isAtOrAfter(a: number, b: number): boolean {
  return a > b || isEqualApprox(a, b);
}

/** `Animation::is_greater_approx`. */
export function isAfter(a: number, b: number): boolean {
  return a > b && !isEqualApprox(a, b);
}
