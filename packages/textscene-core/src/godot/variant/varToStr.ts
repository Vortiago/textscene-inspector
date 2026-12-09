import { VARIANT_TYPE, variantTypeName } from './variantType.js';
import { componentLiteral, floatLiteral } from './variantWriter.js';
import { stringLiteral } from '../string/string.js';
import type { ContainerType, PackedNumberType, ResourceReference, VariantValue } from './variantValue.js';

const T = VARIANT_TYPE;

/** `String::c_escape` (`ustring.cpp:4477-4491`), which a StringName, a NodePath and a packed string take. */
export function cEscape(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('\x07', '\\a')
    .replaceAll('\b', '\\b')
    .replaceAll('\f', '\\f')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t')
    .replaceAll('\v', '\\v')
    .replaceAll("'", "\\'")
    .replaceAll('"', '\\"');
}

const COMPONENT_NAMES: Readonly<Partial<Record<number, string>>> = {
  [T.VECTOR2]: 'Vector2',
  [T.RECT2]: 'Rect2',
  [T.VECTOR3]: 'Vector3',
  [T.VECTOR4]: 'Vector4',
  [T.TRANSFORM2D]: 'Transform2D',
  [T.PLANE]: 'Plane',
  [T.QUATERNION]: 'Quaternion',
  [T.AABB]: 'AABB',
  [T.BASIS]: 'Basis',
  [T.TRANSFORM3D]: 'Transform3D',
  [T.PROJECTION]: 'Projection',
  [T.COLOR]: 'Color',
};

const INTEGER_COMPONENT_NAMES: Readonly<Partial<Record<number, string>>> = {
  [T.VECTOR2I]: 'Vector2i',
  [T.RECT2I]: 'Rect2i',
  [T.VECTOR3I]: 'Vector3i',
  [T.VECTOR4I]: 'Vector4i',
};

const PACKED_NAMES: Readonly<Partial<Record<number, string>>> = {
  [T.PACKED_INT32_ARRAY]: 'PackedInt32Array',
  [T.PACKED_INT64_ARRAY]: 'PackedInt64Array',
  [T.PACKED_FLOAT32_ARRAY]: 'PackedFloat32Array',
  [T.PACKED_FLOAT64_ARRAY]: 'PackedFloat64Array',
  [T.PACKED_VECTOR2_ARRAY]: 'PackedVector2Array',
  [T.PACKED_VECTOR3_ARRAY]: 'PackedVector3Array',
  [T.PACKED_COLOR_ARRAY]: 'PackedColorArray',
  [T.PACKED_VECTOR4_ARRAY]: 'PackedVector4Array',
};

/**
 * `rtos_fix` (`variant_parser.cpp:1985-1999`): `0` for a zero of either sign.
 * @perFrame
 */
function realLiteral(value: number): string {
  return value === 0 ? '0' : componentLiteral(value);
}

function integerLiteral(value: number): string {
  return String(value === 0 ? 0 : value);
}

/** `encode_resource_reference` (`variant_parser.cpp:2001-2009`): the uid first where the file has one. */
function resourceLiteral({ path, uid }: ResourceReference): string {
  return uid ? `Resource("${uid}", "${cEscapeMultiline(path)}")` : `Resource("${cEscapeMultiline(path)}")`;
}

function cEscapeMultiline(text: string): string {
  const literal = stringLiteral(text);
  return literal.substring(1, literal.length - 1);
}

function containerTypeName(type: ContainerType | undefined): string {
  if (!type) return 'Variant';
  if ('unverifiedScript' in type) return resourceLiteral(type.unverifiedScript);
  return 'className' in type ? type.className : variantTypeName(type.builtin)!;
}

/** `StringLikeVariantOrder`: strings and StringNames by their text, else by type, then by value. */
function keyOrder(a: VariantValue, b: VariantValue): number {
  if (isStringLike(a) && isStringLike(b)) {
    const left = (a as { value: string }).value;
    const right = (b as { value: string }).value;
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (a.type !== b.type) return a.type - b.type;
  if ('value' in a && 'value' in b) return valueOrder(a.value, b.value);
  return 0;
}

function isStringLike(value: VariantValue): boolean {
  return value.type === T.STRING || value.type === T.STRING_NAME;
}

function valueOrder(a: unknown, b: unknown): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const order = valueOrder(a[i], b[i]);
      if (order !== 0) return order;
    }
    return a.length - b.length;
  }
  return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0;
}

function entryOrder(
  a: readonly [VariantValue, VariantValue],
  b: readonly [VariantValue, VariantValue]
): number {
  return keyOrder(a[0], b[0]);
}

function dictionaryText(value: Extract<VariantValue, { type: typeof T.DICTIONARY }>): string {
  const sorted: (readonly [VariantValue, VariantValue])[] = [];
  for (let i = 0; i < value.entries.length; i++) sorted.push(value.entries[i]!);
  sorted.sort(entryOrder);
  let body = '{}';
  if (sorted.length > 0) {
    body = '{\n';
    for (let i = 0; i < sorted.length; i++) {
      body += `${i > 0 ? ',\n' : ''}${varToStr(sorted[i]![0])}: ${varToStr(sorted[i]![1])}`;
    }
    body += '\n}';
  }
  if (!value.keyType && !value.valueType) return body;
  return `Dictionary[${containerTypeName(value.keyType)}, ${containerTypeName(value.valueType)}](${body})`;
}

function arrayText(value: Extract<VariantValue, { type: typeof T.ARRAY }>): string {
  let body = '[';
  for (let i = 0; i < value.elements.length; i++)
    body += `${i > 0 ? ', ' : ''}${varToStr(value.elements[i]!)}`;
  body += ']';
  return value.elementType ? `Array[${containerTypeName(value.elementType)}](${body})` : body;
}

function objectText(value: Extract<VariantValue, { type: typeof T.OBJECT }>): string {
  if (value.resource) return resourceLiteral(value.resource);
  if (!value.className) return 'null';
  const entries = value.properties ?? [];
  let properties = '';
  for (let i = 0; i < entries.length; i++) {
    properties += `${i > 0 ? ',' : ''}"${entries[i]![0]}":${varToStr(entries[i]![1])}`;
  }
  return `Object(${value.className},${properties})\n`;
}

/** The literals of `items`, each written by `literal`, joined with a comma and a space. */
function joinedLiterals(items: ArrayLike<number>, literal: (item: number) => string): string {
  let text = '';
  for (let i = 0; i < items.length; i++) text += `${i > 0 ? ', ' : ''}${literal(items[i]!)}`;
  return text;
}

function int64Text(value: Extract<VariantValue, { type: PackedNumberType }>): string {
  let text = '';
  for (let i = 0; i < value.value.length; i++) {
    text += `${i > 0 ? ', ' : ''}${value.exactIntegers?.[i] ?? integerLiteral(value.value[i]!)}`;
  }
  return text;
}

function stringsText(strings: readonly string[]): string {
  let text = '';
  for (let i = 0; i < strings.length; i++) text += `${i > 0 ? ', ' : ''}"${cEscape(strings[i]!)}"`;
  return text;
}

/** `var_to_str` writes in the compatible form, a list of bytes, not base64: `variant_parser.h:163`. */
function bytesText(bytes: readonly number[]): string {
  return `PackedByteArray(${bytes.join(', ')})`;
}

/**
 * `var_to_str` of `value`.
 * @perFrame
 */
export function varToStr(value: VariantValue): string {
  switch (value.type) {
    case T.NIL:
      return 'null';
    case T.BOOL:
      return value.value ? 'true' : 'false';
    case T.INT:
      return value.exactInteger ?? integerLiteral(value.value);
    case T.FLOAT:
      return value.value === 0 ? '0.0' : floatLiteral(value.value);
    case T.STRING:
      return stringLiteral(value.value);
    case T.STRING_NAME:
      return `&"${cEscape(value.value)}"`;
    case T.NODE_PATH:
      return `NodePath("${cEscape(value.value)}")`;
    case T.RID:
      return value.value === 0 ? 'RID()' : `RID(${value.exactInteger ?? value.value})`;
    case T.SIGNAL:
      return 'Signal()';
    case T.CALLABLE:
      return 'Callable()';
    case T.OBJECT:
      return objectText(value);
    case T.DICTIONARY:
      return dictionaryText(value);
    case T.ARRAY:
      return arrayText(value);
    case T.PACKED_INT64_ARRAY:
      return `PackedInt64Array(${int64Text(value)})`;
    case T.PACKED_BYTE_ARRAY:
      return bytesText(value.value);
    case T.PACKED_STRING_ARRAY:
      return `PackedStringArray(${stringsText(value.value)})`;
  }
  const components = (value as { value: readonly number[] }).value;
  const integerName = INTEGER_COMPONENT_NAMES[value.type];
  if (integerName) return `${integerName}(${joinedLiterals(components, integerLiteral)})`;
  const isWhole = value.type === T.PACKED_INT32_ARRAY;
  const name = COMPONENT_NAMES[value.type] ?? PACKED_NAMES[value.type]!;
  return `${name}(${joinedLiterals(components, isWhole ? integerLiteral : realLiteral)})`;
}
