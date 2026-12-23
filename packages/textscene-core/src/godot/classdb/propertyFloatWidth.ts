import type { FloatWidth } from '../variant/floatWidth.js';
import { findInClassChain } from './classBaseTypes.js';
import { DOUBLE_PROPERTIES } from './doubleProperties.generated.js';

/** The width `className`'s float property is stored at, from the class that declares it. */
export function propertyFloatWidth(className: string, property: string): FloatWidth {
  const declared = findInClassChain(className, (type) =>
    Object.hasOwn(DOUBLE_PROPERTIES, type) && DOUBLE_PROPERTIES[type]!.includes(property)
      ? ('float64' as const)
      : undefined
  );
  return declared ?? 'float32';
}
