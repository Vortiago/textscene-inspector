/** `variant_parser.cpp`'s constructor-call literals, as the engine reads them. */

/**
 * Godot's reader tokenises rather than pattern-matches: `VariantParser::get_token` discards any character `<= 32` before a
 * token (variant_parser.cpp:415-417), and the `NodePath` / `SubResource` / `ExtResource` branches ask only for the next token
 * to be `(` (`:1089-1093`), so `SubResource ( "id" )` loads like the tight form. Only a hand-edited file carries the spaces.
 * Every pattern below derives from one body string per literal, so no copy can diverge on padding.
 */
import { TSCN_FLOAT_PATTERN_SOURCE, TSCN_FLOAT_RE } from './number.js';
import { classExists } from '../classdb/classBaseTypes.js';
import {
  STRING_LITERAL_SOURCE,
  dropTrailingComma,
  literalText,
  splitTopLevel,
  stringLiteralBodies,
  stringToInt,
} from '../string/string.js';
import { stringToDouble } from '../string/strtod.js';
import { int64ToFloat32, wrapInt32 } from './cInteger.js';
import { toUint32 } from './intWidth.js';
import { boolLiteralAsNumber, boolSlotValue, scalarSlotValue } from './variantBool.js';
import { slotInt } from './intSlots.js';
import { narrowFloatToInt32 } from './intReader.js';
import { Tokens } from './tokens.js';
import { readVariant, type VariantReading } from './strToVar.js';
import { assignedArray, canAssignArrayElements, castVariant, toFloat } from './variantCast.js';
import { SECTION_READING } from './tagReader.js';
import { VARIANT_TYPE, variantTypeOfName } from './variantType.js';
import type { VariantValue } from './variantValue.js';
import { hasAssignedDictionaryEntries } from './fileContainers.js';
import type { Vector2 } from '../math/vector.js';

const WS = '\\s*';

/**
 * A `NodePath("…")` literal, capturing the path. An empty path is legal and common.
 * `[^"]*`, not `.*`: the greedy form reads `NodePath("a") junk NodePath("b")` as one path.
 */
const NODE_PATH_BODY = `NodePath${WS}\\(${WS}"([^"]*)"${WS}\\)`;

/**
 * A bare `[…]` array literal, capturing the body. Exported for a caller that parses the body. A caller that only needs
 * the shape uses `v.arrayLiteral` instead of re-deriving this.
 */
export const ARRAY_LITERAL_RE = /^\[([\s\S]*)\]$/;

/**
 * {@link ARRAY_LITERAL_RE} with the padding the other packed spellings take. A multi-line value keeps its last raw
 * line, so `]` can arrive with trailing blanks the tokenizer skips.
 */
const PADDED_ARRAY_LITERAL_RE = new RegExp(`^${WS}\\[([\\s\\S]*)\\]${WS}$`);

/**
 * A bare `[…]` or a typed `Array[Type]([…])` literal. The writer wraps elements in `Array[Type](…)` when `Array::is_typed()`
 * (variant_parser.cpp:2341-2344), that is when the `ADD_PROPERTY` carries `PROPERTY_HINT_ARRAY_TYPE`. So which spelling a
 * validator accepts is a per-property fact its call site states.
 */
const TYPED_OR_BARE_ARRAY_RE = /^(?:\[[\s\S]*\]|Array\s*\[[^[\]]+\]\s*\(\s*\[[\s\S]*\]\s*\))$/;

/** A typed `Array[T]([…])` wrapper alone, capturing the element type `T` and the elements. */
export const TYPED_WRAPPER_RE = /^Array\s*\[([^[\]]+)\]\s*\(\s*\[([\s\S]*)\]\s*\)$/;

/** The text between the brackets of a bare `[…]` or a typed `Array[T]([…])` value, or null for neither. */
export function arrayLiteralBody(value: string): string | null {
  const text = value.trim();
  return TYPED_WRAPPER_RE.exec(text)?.[2] ?? ARRAY_LITERAL_RE.exec(text)?.[1] ?? null;
}

// variant_parser.cpp:1347
const SCRIPT_TYPE_RE = compositeCallPrefix('Resource', 'SubResource', 'ExtResource');

/** Whether an element type names a script, whose base class stands in the script's own file. */
export const isScriptType = (elementType: string): boolean => SCRIPT_TYPE_RE.test(elementType);

// variant_parser.cpp:1371
/**
 * Null too for a class Godot does not know.
 *
 * @canonical The element type that an `Array[T]([…])` literal gives its array, or null for an untyped array
 */
export function arrayElementType(value: string): string | null {
  const name = TYPED_WRAPPER_RE.exec(value.trim())?.[1]!.trim();
  if (name === undefined) return null;
  return variantTypeOfName(name) || isScriptType(name) || classExists(name) ? name : null;
}

/**
 * A whole `Packed…Array(…)` constructor call, capturing the argument body. Built, not written out: a hand-written copy
 * drops the padding the tokenizer discards, and a padded `PackedByteArray ( … )` then decodes to nothing.
 * The body is greedy to the last paren, for a value that is one constructor call. To scan a larger string, use
 * `packedArrayCallAnywhere`, whose body stops at the first paren.
 */
export function packedArrayLiteral(typeName: string): RegExp {
  return new RegExp(`^${WS}${typeName}${WS}\\(([\\s\\S]*)\\)${WS}$`);
}

/**
 * `TypeName(` at the start of a value: a discriminator, not a parse, for a caller asking only which composite this is.
 * It has the same leading and inner padding tolerance as every builder here.
 */
export function compositeCallPrefix(...typeNames: readonly string[]): RegExp {
  return new RegExp(`^${WS}(?:${typeNames.join('|')})${WS}\\(`);
}

/** Reads the `TypeName(…)` calls inside a larger value, each body up to its first `)`. */
interface CallBodyReader {
  /** The first body, or null when the value holds no closed call. */
  first(text: string): string | null;
  /** Every body, in order. */
  all(text: string): string[];
}

/** One call body, and the index just past its `)`. */
interface CallBody {
  body: string;
  end: number;
}

/**
 * The first call `opener` starts at or after `from`, its body up to the first `)`, or null when none closes.
 * `opener` is a `g` pattern that ends at the `(`. A call with no `)` after it ends the scan: no later call can find
 * one either, where an unanchored `\(([^)]*)\)` search rescans to the end from every opener, in quadratic time.
 */
function nextCallBody(opener: RegExp, text: string, from: number): CallBody | null {
  opener.lastIndex = from;
  if (!opener.test(text)) return null;
  const bodyStart = opener.lastIndex;
  const close = text.indexOf(')', bodyStart);
  return close === -1 ? null : { body: text.slice(bodyStart, close), end: close + 1 };
}

/** A {@link CallBodyReader} over the calls `openerSource` opens, the pattern ending at the `(`. */
function callBodyReader(openerSource: string): CallBodyReader {
  // One `g` instance per reader: each scan sets `lastIndex` before every read and runs to its end synchronously.
  const opener = new RegExp(openerSource, 'g');
  return {
    first: (text) => nextCallBody(opener, text, 0)?.body ?? null,
    all: (text) => {
      const bodies: string[] = [];
      for (
        let call = nextCallBody(opener, text, 0);
        call !== null;
        call = nextCallBody(opener, text, call.end)
      ) {
        bodies.push(call.body);
      }
      return bodies;
    },
  };
}

/** The `TypeName(…)` calls anywhere in a larger value. Linear in the value's length, as {@link nextCallBody} says. */
export function packedArrayCallAnywhere(typeName: string): CallBodyReader {
  return callBodyReader(`${typeName}${WS}\\(`);
}

/**
 * The body of the first `TypeName(…)` call a Dictionary key holds, up to the first `)`, or null when it holds none:
 * the constructor spelling the writer emits. A packed read such as `d["cells"]` (grid_map.cpp:67)
 * also converts `[…]` and `Array[T]([…])` (variant.cpp:2094-2098), which this does not read:
 * `dictPackedField` (`packedArrayFields.ts`) reads all three.
 */
export function dictCallField(key: string, typeName: string): (text: string) => string | null {
  return callBodyReader(`"${key}"${WS}:${WS}${typeName}${WS}\\(`).first;
}

/**
 * A field of a serialised Dictionary whose value is a number, `[1]` the literal. Pass `global` for a repeated scan: a
 * `g`-flagged RegExp carries `lastIndex`, so each caller needs its own instance.
 * The value runs to its `,`/`}`, so `1.2.3` matches nothing instead of reading `1.2`. The grammar is the writer's, `inf` included:
 * a caller that cannot use `inf` rejects it, but one that stopped matching there would pair later values with the wrong keys.
 * It lives here because `godotLiteralGrammar.guard.test.ts` forbids a second reader of the scalar grammar.
 */
export function dictNumberField(key: string, global = false): RegExp {
  return new RegExp(`"${key}"${WS}:${WS}(${TSCN_FLOAT_PATTERN_SOURCE})${WS}(?=[,}])`, global ? 'g' : '');
}

/**
 * A field of a serialised Dictionary whose value is a bool. `[1]` is the raw spelling for `boolSlotValue` to convert: `true`,
 * `false` or a number, which a bool slot converts (`variant.cpp:550-558`). The value runs to its `,`/`}`, as in {@link dictNumberField}.
 */
export function dictBoolField(key: string): RegExp {
  return new RegExp(`"${key}"${WS}:${WS}(true|false|${TSCN_FLOAT_PATTERN_SOURCE})${WS}(?=[,}])`);
}

const DICTIONARY_ENTRY_RE = new RegExp(
  `^(${WS}[&@]?${STRING_LITERAL_SOURCE}|[+-]?\\d+)${WS}:${WS}([\\s\\S]*)$`
);

/** A Dictionary entry keyed by an int or a string, with the double its value converts to. */
export type NumberEntry = readonly [key: number | string, value: number];

/** The text of a string literal, less the `&` or `@` sigil of a StringName. */
const stringContent = (literal: string): string => literalText(literal.replace(/^@/, ''));

/** @canonical The FLOAT argument a file's Variant passes to a setter (variant.h:380-396). */
export function fileFloatArgument(
  raw: string | undefined,
  mode: 'strictNumeric' | 'firstVariantFloat32' = 'strictNumeric'
): number | undefined {
  if (raw === undefined) return undefined;
  const firstVariant = mode === 'firstVariantFloat32';
  const text = firstVariant ? raw : raw.trim();
  const parsed = readVariant(text, SECTION_READING);
  if ('error' in parsed) return undefined;
  const { value } = parsed;
  if (firstVariant) {
    // variant.h:386-389
    if (value.type === VARIANT_TYPE.INT && value.exactInteger)
      return int64ToFloat32(BigInt(value.exactInteger));
    return Math.fround(toFloat(value));
  }
  if (value.type === VARIANT_TYPE.INT || value.type === VARIANT_TYPE.FLOAT) {
    if (!TSCN_FLOAT_RE.test(text)) return undefined;
    // Named infinities and NaN reach the setter as their Variant values (variant_parser.cpp:701-706).
    if (value.type === VARIANT_TYPE.FLOAT && /\d/.test(text)) return stringToDouble(text);
  }
  return toFloat(value);
}

/** @canonical The BOOL argument a file's Variant passes to a setter (variant_op.cpp:1114-1122). */
export function fileBoolArgument(
  raw: string,
  reading: VariantReading = SECTION_READING,
  fallback = false
): boolean {
  const scalar = boolSlotValue(raw);
  if (scalar !== undefined) return scalar;
  const parsed = readVariant(raw, { classExists, ...reading });
  if ('error' in parsed) return fallback;
  if (!hasAssignedElements(parsed.value, reading)) return false;
  const converted = castVariant(parsed.value, VARIANT_TYPE.BOOL);
  return converted.type === VARIANT_TYPE.BOOL && converted.value;
}

// The reader leaves only an unverified script side unassigned. This takes the script as valid.
function hasAssignedElements(value: VariantValue, reading: VariantReading): boolean {
  if (value.type === VARIANT_TYPE.ARRAY && value.elementType) {
    return canAssignArrayElements(value);
  }
  if (value.type !== VARIANT_TYPE.DICTIONARY || (!value.keyType && !value.valueType)) return true;
  return hasAssignedDictionaryEntries(value, reading.ridSourceOf);
}

/** @canonical The Vector2i argument a file's Variant passes to a setter (variant.cpp:1769-1785). */
export function fileVector2iArgument(raw: string): Vector2 | undefined {
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return undefined;
  const value = parsed.value;
  if (value.type === VARIANT_TYPE.VECTOR2I) return { x: value.value[0]!, y: value.value[1]! };
  const converted = castVariant(value, VARIANT_TYPE.VECTOR2);
  if (converted.type === VARIANT_TYPE.VECTOR2) {
    return { x: narrowFloatToInt32(converted.value[0]!), y: narrowFloatToInt32(converted.value[1]!) };
  }
}

function integerBits(value: VariantValue): number | undefined {
  const integer = castVariant(value, VARIANT_TYPE.INT);
  if (integer.type !== VARIANT_TYPE.INT) return undefined;
  return wrapInt32(integer.exactInteger ? BigInt(integer.exactInteger) : integer.value);
}

// variant.h:498-501
/** @canonical An unsigned 32-bit enum argument cast through the first Variant's int64 value */
export function fileEnumArgument(raw: string): number | undefined {
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return undefined;
  const bits = integerBits(parsed.value);
  return bits === undefined ? undefined : toUint32(bits);
}

// variant.h:360-377
/** @canonical An int32 argument cast from the first Variant, whatever text follows it */
export function firstVariantInt32Argument(raw: string): number | undefined {
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return undefined;
  const { value } = parsed;
  return value.type === VARIANT_TYPE.FLOAT ? narrowFloatToInt32(value.value) : integerBits(value);
}

/** @canonical The int32 argument a file's Variant passes to a setter (variant.h:360-377). */
export function fileInt32Argument(raw: string): number | undefined {
  const asFloat = scalarSlotValue(raw);
  if (asFloat !== null) return slotInt(raw) ?? narrowFloatToInt32(asFloat);
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return undefined;
  if (parsed.value.type === VARIANT_TYPE.STRING) return stringToInt(parsed.value.value);
  if (parsed.value.type === VARIANT_TYPE.INT || parsed.value.type === VARIANT_TYPE.FLOAT) return undefined;
  return 0;
}

/** @canonical The PackedFloat32Array argument a file's Variant passes to a setter (variant.cpp:2167-2173). */
export function fileFloat32ArrayArgument(raw: string | undefined): number[] | undefined {
  if (raw === undefined) return undefined;
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return undefined;
  const floats = castVariant(assignedArray(parsed.value), VARIANT_TYPE.PACKED_FLOAT32_ARRAY);
  return floats.type === VARIANT_TYPE.PACKED_FLOAT32_ARRAY ? [...floats.value] : [];
}

/** A file String is decoded by get_token before Variant::_to_float reads its numeric prefix. */
function stringLiteralToDouble(literal: string): number {
  const token = new Tokens(literal).next();
  return token.kind === 'string' ? stringToDouble(token.text) : 0;
}

/** `Variant::operator double` (`variant.h:380-396`): nil, bool, int, float and string convert, any other type is 0. */
function variantAsDouble(raw: string): number {
  const text = raw.trim();
  if (isNilLiteral(text)) return 0;
  if (JACKETED_STRING_RE.test(text)) {
    return text.startsWith('"') ? stringLiteralToDouble(text) : stringToDouble(stringContent(text));
  }
  return scalarSlotValue(text) ?? 0;
}

/**
 * The entries of a serialised Dictionary that a lookup by an int or a string key can reach (`&"x"` and `@"x"` included), in
 * order, with each value as a double. An entry with another kind of key is skipped. Null when the text is no Dictionary. It
 * lives here for the reason {@link dictNumberField} gives.
 */
export function dictNumberEntries(raw: string): NumberEntry[] | null {
  const text = raw.trim();
  if (!DICTIONARY_RE.test(text)) return null;
  const entries: NumberEntry[] = [];
  for (const part of dropTrailingComma(splitTopLevel(text.slice(1, -1)))) {
    const match = DICTIONARY_ENTRY_RE.exec(part);
    if (!match) continue;
    const key = match[1]!.trim();
    entries.push([/^[+-]?\d+$/.test(key) ? Number(key) : stringContent(key), variantAsDouble(match[2]!)]);
  }
  return entries;
}

/** A serialised Dictionary's `"key":`, to test that the key is present whatever its value. */
export function dictKey(key: string): RegExp {
  return new RegExp(`"${key}"${WS}:`);
}

/**
 * A field of a serialised Dictionary whose value is one string literal, `[1]` the literal with its
 * quotes and any `&` (StringName) or `@` sigil, for the caller's unquote to strip. The value runs
 * to its `,`/`}`, as in {@link dictNumberField}, so `"a" "b"` matches nothing instead of reading `a`.
 */
export function dictStringField(key: string): RegExp {
  return new RegExp(`"${key}"${WS}:${WS}([&@]?${STRING_LITERAL_SOURCE})${WS}(?=[,}])`);
}

/**
 * A whole value that is nil, in either spelling: `variant_parser.cpp:699` takes `null` and `nil` through one arm to
 * `Variant()`. The writer emits only `null` (`:2013`), a write-side fact that does not bound the loader. Whole values only:
 * `_parse_construct` (`:552-598`) admits an identifier only where `stor_fix` (`:149-159`) knows it (`inf`, `-inf`, `inf_neg`,
 * `nan`), so `Vector2(nil, 0)` is an `ERR_PARSE_ERROR` and the composite grammars must not take this.
 */
export function isNilLiteral(value: string): boolean {
  return NIL_LITERAL_RE.test(value);
}

const NIL_LITERAL_RE = /^\s*(?:null|nil)\s*$/;

/**
 * A value that is exactly a `NodePath("…")` literal, the shape check for an element of `Array[NodePath]([…])`. A NodePath
 * slot also takes a bare string, which is {@link nodePathLiteral}'s question. No `g` flag, so `.test()` is stateless.
 */
export const NODE_PATH_LITERAL_RE = new RegExp(`^${NODE_PATH_BODY}$`);

/** A whole value that is one plain quoted string, capturing the body. */
const QUOTED_STRING_RE = /^"([^"]*)"$/;

/**
 * The path a NodePath slot stores from this value, or null when it stores none: the `NodePath("…")` literal, or the bare
 * `"…"` string `can_convert_strict` converts (`variant.cpp:746-749`: `case NODE_PATH: valid[] = { STRING, NIL }`), which
 * `Variant::operator NodePath()` (`:2001`) builds from. A StringName is not in that list, so `&"…"` is null. `NodePath("")`
 * is `''`, not null, so a cleared key keeps its meaning (unset). Neither form decodes escapes: resolvers compare the body as written.
 */
export function nodePathLiteral(raw: string): string | null {
  const value = raw.trim();
  return NODE_PATH_LITERAL_RE.exec(value)?.[1] ?? QUOTED_STRING_RE.exec(value)?.[1] ?? null;
}

/**
 * The element type Godot names inside `Array[T]([…])` for each packed type. The getter decides the spelling: a
 * `TypedArray<T>` behind a `PropertyInfo(Variant::PACKED_*, …)` takes the `is_typed()` branch
 * (`variant_parser.cpp:2341-2344`) and writes `Array[T]([…])`, not the declared packed name.
 */
const PACKED_ELEMENT_TYPE: Readonly<Record<string, string>> = {
  PackedByteArray: 'int',
  PackedInt32Array: 'int',
  PackedInt64Array: 'int',
  PackedFloat32Array: 'float',
  PackedFloat64Array: 'float',
  PackedStringArray: 'String',
  PackedVector2Array: 'Vector2',
  PackedVector3Array: 'Vector3',
  PackedVector4Array: 'Vector4',
  PackedColorArray: 'Color',
};

/**
 * The three spellings a packed slot accepts, packed form first. `can_convert_strict` lists ARRAY as a source for every
 * PACKED_* type (`variant.cpp:467-473`) and the write converts: on 4.6.3 `points = [Vector2(0, 0), Vector2(5, 5)]` stores a
 * PackedVector2Array and `split_offsets = Array[int]([3, 7])` a PackedInt32Array. The packed constructor takes a flat list,
 * divided by the group size (`variant_parser.cpp:1555`), while the other two hold one element each. `[0]` is the packed form.
 */
export function packedArrayForms(packedTypeName: string): readonly RegExp[] {
  const element = packedElementType(packedTypeName);
  return [
    packedArrayLiteral(packedTypeName),
    new RegExp(`^${WS}Array${WS}\\[${WS}${element}${WS}\\]${WS}\\(${WS}\\[([\\s\\S]*)\\]${WS}\\)${WS}$`),
    PADDED_ARRAY_LITERAL_RE,
  ];
}

/**
 * The type each element of the bare and typed bodies is spelled with, and the
 * `T` the typed wrapper names.
 */
export function packedElementType(packedTypeName: string): string {
  return PACKED_ELEMENT_TYPE[packedTypeName] ?? packedTypeName;
}

/** Which body shape a packed value carries, and the body itself, trimmed. */
export interface PackedArrayBody {
  /** The packed constructor's flat argument list, rather than one element per comma. */
  flat: boolean;
  body: string;
}

/** The body of a packed, typed or untyped array literal. An array of an unknown element type is untyped. */
export function packedArrayBody(forms: readonly RegExp[], value: string): PackedArrayBody | null {
  for (let i = 0; i < forms.length; i++) {
    const match = forms[i]!.exec(value);
    if (match) return { flat: i === 0, body: match[1]!.trim() };
  }
  // variant_parser.cpp:1371
  const untyped = arrayElementType(value) === null ? arrayLiteralBody(value) : null;
  return untyped === null ? null : { flat: false, body: untyped.trim() };
}

/** {@link packedArrayForms} for `PackedStringArray`, built once for every reader of a string-array slot. */
export const STRING_ARRAY_FORMS = packedArrayForms('PackedStringArray');

/**
 * The body of each `"…"` element of a `PackedStringArray(…)`, `Array[String]([…])` or bare `[…]`, escapes still as
 * written, or null when the value is none of the three or an element is not one string literal. Each element must be
 * one TK_STRING (variant_parser.cpp:1526-1529), and one trailing comma loads ({@link stringLiteralBodies}).
 */
export function stringArrayBodies(value: string): string[] | null {
  const parsed = packedArrayBody(STRING_ARRAY_FORMS, value);
  return parsed === null ? null : stringLiteralBodies(parsed.body);
}

/** What {@link variantShape} names. `call` is any `Name(…)` constructor or reference. */
export type VariantShape = 'call' | 'string' | 'number' | 'bool' | 'nil' | 'array' | 'dictionary';

/**
 * One TSCN string literal as a STRING or STRING_NAME slot takes it: an optional `&` jacket or its 3.x spelling `@`, kept
 * under `#ifndef DISABLE_DEPRECATED` (`TK_STRING_NAME`, `variant_parser.cpp:262-265`), then one literal and nothing after it.
 */
export const JACKETED_STRING_RE = new RegExp(`^[&@]?${STRING_LITERAL_SOURCE}$`);

const CALL_RE = /^[A-Za-z_]\w*\s*\([\s\S]*\)$/;
const DICTIONARY_RE = /^\{[\s\S]*\}$/;

// A type argument may be an `ExtResource(…)` script (variant_parser.cpp:677, :1187-1322).
export const DICTIONARY_LITERAL_RE = /^(?:\{[\s\S]*\}|Dictionary\s*\[[^[\]]+\]\s*\(\s*\{[\s\S]*\}\s*\))$/;

/**
 * The Variant a whole value opens with its first token, its closing bracket matched, or null when `parse_value`
 * refuses it: a bare identifier it has no branch for (variant_parser.cpp:1619), or an unclosed bracket (:1648-1651).
 * The contents are not read, so a caller that must know an element is readable in full asks a grammar for its type.
 */
export function variantShape(raw: string): VariantShape | null {
  const text = raw.trim();
  if (boolLiteralAsNumber(text) !== undefined) return 'bool';
  if (isNilLiteral(text)) return 'nil';
  if (TSCN_FLOAT_RE.test(text)) return 'number';
  if (JACKETED_STRING_RE.test(text)) return 'string';
  if (TYPED_OR_BARE_ARRAY_RE.test(text)) return 'array';
  if (DICTIONARY_LITERAL_RE.test(text)) return 'dictionary';
  return CALL_RE.test(text) ? 'call' : null;
}
