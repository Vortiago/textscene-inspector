import { stringToInt } from '../string/string.js';
import { storedFromFloat } from '../variant/intReader.js';
import { strToVar } from '../variant/strToVar.js';
import { keptField, type TagField } from '../variant/tagReader.js';
import { integerToken64 } from '../variant/numberToken.js';
import { VARIANT_TYPE } from '../variant/variantType.js';

/** resource_format_text.h:46 */
export const FORMAT_VERSION = 4;

/**
 * resource_format_text.cpp:1151-1169
 * @canonical Whether Godot accepts the tag name as a text resource header
 */
export function isTextResourceHeader(type: string): boolean {
  return type === 'gd_scene' || type === 'gd_resource';
}

/**
 * resource_format_text.cpp:1139-1141
 * @canonical The tag's numeric or string format field as a C++ int
 */
export function readTagFormat(content: string, fields: readonly TagField[]): number | null {
  const field = keptField(fields, 'format');
  if (!field) return null;
  const written = content.slice(field.start, field.end);
  const value = strToVar(written);
  if (value?.type === VARIANT_TYPE.STRING) return stringToInt(value.value);
  if (value?.type === VARIANT_TYPE.INT) {
    const tokenText = written.endsWith('\0') ? written.slice(0, -1) : written;
    return Number(BigInt.asIntN(32, integerToken64(tokenText)));
  }
  if (value?.type !== VARIANT_TYPE.FLOAT) return null;
  const stored = storedFromFloat(value.value, written, 'int32', true);
  return Number.isFinite(stored) ? stored : null;
}

/** Required fields by tag, in check order (resource_format_text.cpp:311-331, :392, :466-560, :1155). */
const REQUIRED_FIELDS: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries({
    gd_resource: ['type'],
    ext_resource: ['path', 'type', 'id'],
    sub_resource: ['type', 'id'],
    connection: ['from', 'to', 'signal', 'method'],
    editable: ['path'],
  })
);

/** The first field the loader requires of a `type` tag that `keys` lacks, or undefined. */
export function missingField(type: string, keys: readonly string[]): string | undefined {
  // eslint-disable-next-line work/no-nested-scan -- a tag type requires at most 4 fields.
  return REQUIRED_FIELDS.get(type)?.find((field) => !keys.includes(field));
}

/** Whether the loader reads a body after a `type` tag (resource_format_text.cpp:40, :1185). */
export function hasBody(type: string): boolean {
  return type === 'node' || type === 'sub_resource' || type === 'resource';
}

/** The `parent=` of a node directly under the scene root (`resource_format_text.cpp:2018`). */
export const TEXT_RESOURCE_ROOT_PARENT = '.';

/** The last format with integer ids: version 3 introduced string ids (`resource_format_text.h:44`). */
export const TEXT_RESOURCE_LAST_INTEGER_ID_FORMAT = 2;
