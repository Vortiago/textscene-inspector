import { storedReal } from '../math/real.js';
import { scalarSlotValue } from './variantBool.js';

/** The C++ type of a setter's float argument: a `float` or `real_t`, or a `double`. */
export type FloatWidth = 'float32' | 'float64';

/** @canonical A number as a float slot of either width holds it */
export function storedFloat(value: number, width: FloatWidth): number {
  return width === 'float64' ? value : storedReal(value);
}

/** @canonical The number a property literal leaves in a float32 slot, null for text no slot reads */
export function realSlotValue(text: string): number | null {
  const value = scalarSlotValue(text);
  return value === null ? null : storedReal(value);
}
