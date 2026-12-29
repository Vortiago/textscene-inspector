import { SECTION_READING } from '../../godot/variant/tagReader.js';
import { readVariant } from '../../godot/variant/strToVar.js';
import { slotInt } from '../../godot/variant/intSlots.js';
import { VARIANT_TYPE } from '../../godot/variant/variantType.js';

/** Whether the value a file writes is a Variant of `type`, for a `_set` that refuses any other. */
export function isVariantOf(raw: string, type: number): boolean {
  const parsed = readVariant(raw, SECTION_READING);
  return !('error' in parsed) && parsed.value.type === type;
}

/** The int32 a file's INT Variant holds, or nothing for a Variant of another type. */
export function intVariant(raw: string): number | undefined {
  return isVariantOf(raw, VARIANT_TYPE.INT) ? (slotInt(raw) ?? undefined) : undefined;
}

/** The value a file's BOOL Variant holds, or nothing for a Variant of another type. */
export function boolVariant(raw: string): boolean | undefined {
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed || parsed.value.type !== VARIANT_TYPE.BOOL) return undefined;
  return parsed.value.value;
}
