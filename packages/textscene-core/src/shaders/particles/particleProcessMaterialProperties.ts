import { castVariant } from '../../godot/variant/variantCast.js';
import { readVariant } from '../../godot/variant/strToVar.js';
import { VARIANT_TYPE } from '../../godot/variant/variantType.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';

/** The value a setter of type `slot` receives, or undefined where the file writes none. */
export function readSlot(
  properties: Readonly<Record<string, string>>,
  name: string,
  slot: number
): VariantValue | undefined {
  const text = properties[name];
  if (text === undefined) return undefined;
  const read = readVariant(text);
  return 'value' in read ? castVariant(read.value, slot) : undefined;
}

/** The number of an INT or FLOAT value. */
export function numberOf(value: VariantValue): number {
  if (value.type === VARIANT_TYPE.INT || value.type === VARIANT_TYPE.FLOAT) return value.value;
  throw new Error(`expected an INT or FLOAT value, got type ${value.type}`);
}

/** The flag of a BOOL value. */
export function flagOf(value: VariantValue): boolean {
  if (value.type === VARIANT_TYPE.BOOL) return value.value;
  throw new Error(`expected a BOOL value, got type ${value.type}`);
}
