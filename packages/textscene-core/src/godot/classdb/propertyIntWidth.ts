import type { IntWidth } from '../variant/intWidth.js';
import { findInClassChain } from './classBaseTypes.js';
import { INT_WIDTHS } from './intWidths.generated.js';

/** The width `className`'s int property is stored at, from the class that declares it. */
export function propertyIntWidth(className: string, property: string): IntWidth {
  const declared = findInClassChain(className, (type) =>
    Object.hasOwn(INT_WIDTHS, type) && Object.hasOwn(INT_WIDTHS[type]!, property)
      ? INT_WIDTHS[type]![property]
      : undefined
  );
  return declared ?? 'int32';
}
