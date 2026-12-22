import type { PropertyValidator } from '../../ValidatorRegistry.js';
import { propertyError } from '../propertyError.js';
import { parseGodotFloat, TSCN_FLOAT_RE } from '../../../godot/variant/number.js';
import { readerLimitedInt, statedElement } from '../../../godot/variant/intReader.js';
import {
  packedArrayBody,
  packedArrayForms,
  packedArrayLiteral,
  packedElementType,
  STRING_ARRAY_FORMS,
} from '../../../godot/variant/variantParser.js';
import { type IntWidth } from '../../../godot/variant/intWidth.js';
import { dropTrailingComma, splitTopLevel, stringLiteralBodies } from '../../../godot/string/string.js';
import { readPackedByteArrayLiteral } from '../../../godot/variant/packedBytes.js';
import { compositeSpellings } from '../../../godot/variant/variantConversion.js';
import type { ParseError } from '../../types.js';
import { markIntSlot } from '../intSlot.js';
import { formatCode, valueCode } from './codes.js';
import { accepts, shape } from './grounding.js';
import { arrayLiteralElements, scalarCombinators } from './scalars.js';

/** What each element width calls its type in a message. */
const ELEMENT_HOLDERS: Readonly<Record<IntWidth, string>> = {
  uint8: 'byte',
  int32: '32-bit integer',
  uint32: 'unsigned 32-bit integer',
  int64: '64-bit integer',
};

/** What is wrong with one element of a packed INT array, and which element. */
interface BadIntElement {
  /**
   * `unreadable`: the tokenizer refuses it. `unstorable`: the slot's C++ type
   * alters it. `beyondReader`: an int64 element past 2^53, which Godot carries
   * intact and this reader's double cannot.
   */
  kind: 'unreadable' | 'unstorable' | 'beyondReader';
  text: string;
}

/** A fractional element: it reads and fits, but the conversion drops the fraction. */
interface TruncatedElement {
  text: string;
  /** The int the slot ends up with, already narrowed. */
  stored: number;
}

/**
 * Both verdicts a packed INT body can produce, from one walk, side by side
 * because the caller decides the order: `error` outranks everything, including
 * the caller's later grounded checks, and the `truncated` warning comes last.
 */
interface IntElementVerdict {
  error: BadIntElement | null;
  truncated: TruncatedElement | null;
}

/**
 * The first element of an INT array body, raw or already split, that Godot
 * cannot read or store. `PackedInt32Array` goes through `_parse_construct<int32_t>`
 * (`variant_parser.cpp:1428-1430`), which narrows any number token, so
 * `PackedInt32Array(2e3, 0, 0)` loads: the grammar is not `IS_VALID_INT_RE`'s.
 */
function scanIntElements(body: string | readonly string[], width: IntWidth = 'int32'): IntElementVerdict {
  let truncated: TruncatedElement | null = null;
  for (const part of typeof body === 'string' ? body.split(',') : body) {
    const text = part.trim();
    // `parseGodotInt` spelled out, so the float is in hand for the fractional
    // test without a second `TSCN_FLOAT_RE` run on every element.
    const asFloat = parseGodotFloat(text);
    if (asFloat === null) return { error: { kind: 'unreadable', text }, truncated: null };
    // `width` is the element's C++ type: `PackedByteArray` uses `_parse_byte_array`
    // (`variant_parser.cpp:600`) into a `Vector<uint8_t>` (`:650`) through
    // `Variant::operator uint8_t()` (`variant.cpp:1519-1521`), so Godot alters
    // `300`, `-1` and `1000000000` to 44, 255 and 0.
    const stored = statedElement(asFloat, width);
    if (Number.isNaN(stored)) {
      const kind = readerLimitedInt(asFloat, text, width) ? 'beyondReader' : 'unstorable';
      return { error: { kind, text }, truncated: null };
    }
    if (truncated === null && Number.isFinite(asFloat) && !Number.isInteger(asFloat)) {
      truncated = { text, stored };
    }
  }
  return { error: null, truncated };
}

/**
 * The diagnostics for the first unusable element of a packed INT body. `_FORMAT`
 * means Godot's parser could not read the element, and `_VALUE` means the slot
 * altered a real value. `width` is the element's C++ type
 * ({@link scanIntElements}), which the message names: `300` is not a byte.
 */
export function badIntElement(
  propertyName: string,
  key: string,
  line: number,
  body: string | readonly string[],
  codes: { format: string; value: string },
  width: IntWidth = 'int32'
): { error: ParseError | null; truncated: ParseError | null } {
  const { error, truncated } = scanIntElements(body, width);
  return {
    error:
      error === null
        ? null
        : error.kind === 'unreadable'
          ? propertyError(
              key,
              line,
              `Property '${propertyName}' contains a non-numeric value: "${error.text}"`,
              codes.format
            )
          : error.kind === 'beyondReader'
            ? propertyError(
                key,
                line,
                `Property '${propertyName}' has an element outside the range this linter reads exactly: "${error.text}". ` +
                  `An int64 element holds it and Godot stores what the file states; no bound on this element is checked here.`,
                codes.value,
                'warning'
              )
            : propertyError(
                key,
                line,
                `Property '${propertyName}' has an element no ${ELEMENT_HOLDERS[width]} can hold: "${error.text}"`,
                codes.value,
                'error'
              ),
    truncated:
      truncated === null
        ? null
        : propertyError(
            key,
            line,
            `Property '${propertyName}' has integer elements, so Godot drops the fractional part of "${truncated.text}" and stores ${truncated.stored}.`,
            codes.value,
            'warning'
          ),
  };
}

/**
 * The first element of an already-extracted FLOAT array body that Godot's
 * tokenizer could not read, or `null` when every one of them is a number.
 *
 * Returns the offending text rather than a `ParseError` so each caller keeps
 * its own property name, message wording and error code.
 */
function firstNonNumericElement(body: string | readonly string[]): string | null {
  for (const part of typeof body === 'string' ? body.split(',') : body) {
    const trimmed = part.trim();
    // The component grammar, not a numeric parse: `Number()` refuses `inf`,
    // which `rtos_fix` writes into these arrays too (variant_parser.cpp:2504,
    // :2519, :2534), while `parseFloat` would accept the trailing garbage in
    // `1abc` that Godot's tokenizer stops at.
    if (!TSCN_FLOAT_RE.test(trimmed)) return trimmed;
  }
  return null;
}

/**
 * The first element of a bare or typed array body Godot could not put in this
 * slot, or null. These spellings hold one whole element per top-level comma,
 * such as `Vector2(0, 0)`, not the packed form's flat `0, 0`.
 */
function firstBadArrayElement(body: string, elementCall: RegExp, groupSize: number): string | null {
  for (const part of splitTopLevel(body)) {
    const trimmed = part.trim();
    if (trimmed === '') continue;
    if (groupSize === 1) {
      if (!TSCN_FLOAT_RE.test(trimmed)) return trimmed;
      continue;
    }
    const call = elementCall.exec(trimmed);
    // The arity is the slot's own: `elementCall` carries only same-arity
    // conversions (`godot/variant/variantConversion.ts`), so `[Vector2i(0, 0)]` is the
    // verbatim read `Variant::operator Vector2()` performs (`variant.cpp:1751-1756`),
    // while `[Vector3(0, 0, 0)]` stays an offender.
    if (!call || splitTopLevel(call[1]!).length !== groupSize) return trimmed;
    if (firstNonNumericElement(call[1]!) !== null) return trimmed;
  }
  return null;
}

/**
 * `Packed<Kind>Array(n1, n2, …)`: a format-only list of fixed-size tuples, empty
 * included. A count off a multiple of `groupSize` loads: `parse_value` divides
 * with integer division (`variant_parser.cpp:1555` Vector2Array, `:1573` Vector3Array,
 * `:1609` ColorArray). `example` overrides the message's default all-zero literal.
 */
function packedTupleArray(
  name: string,
  wrapper: string,
  groupSize: number,
  acceptsLabel: string,
  example: string = Array(groupSize).fill('0').join(', ')
): PropertyValidator {
  const formatErr = formatCode(name);
  // `wrapper` is one of this module's literal type names, never free text, so a
  // RegExp may embed it.
  const FORMS = packedArrayForms(wrapper);
  const element = packedElementType(wrapper);
  // Per validator, not per element: the spelling is fixed by the slot, and a
  // Godot-written body carries thousands of elements. It takes the converted
  // spelling for the same reason the scalar tuple grammar does.
  const ELEMENT_CALL = packedArrayLiteral(compositeSpellings(element));
  return shape((key, value, line) => {
    // The packed constructor's body is a flat argument list, and the other two
    // forms hold one element each. The matched form decides how to read the body.
    const parsed = packedArrayBody(FORMS, value);
    if (parsed === null) {
      return propertyError(
        key,
        line,
        `Property '${name}' must be a ${wrapper} like ${wrapper}(${example}), ` +
          `Array[${element}]([…]) or […], got: ${value}`,
        formatErr
      );
    }
    const { flat, body } = parsed;
    if (body === '') return null;

    const offender = flat
      ? firstNonNumericElement(body)
      : firstBadArrayElement(body, ELEMENT_CALL, groupSize);
    if (offender !== null) {
      return propertyError(
        key,
        line,
        `Property '${name}' contains a non-numeric value: "${offender}"`,
        formatErr
      );
    }
    return null;
  }, acceptsLabel);
}

function intElementCodes(name: string): { format: string; value: string } {
  return { format: formatCode(name), value: valueCode(name) };
}

/** @canonical The element texts of an INT array value, or null for text that none of `forms` matches */
export function intArrayElements(forms: readonly RegExp[], value: string): string[] | null {
  const parsed = packedArrayBody(forms, value);
  if (parsed === null) return null;
  if (parsed.body === '') return [];
  const elements = parsed.body.split(',');
  // Only brackets allow a trailing comma (variant_parser.cpp:562-571).
  return parsed.flat ? elements : dropTrailingComma(elements);
}

// Brackets convert (variant.cpp:780-793).
function packedIntArray(
  name: string,
  wrapper: 'PackedInt32Array' | 'PackedInt64Array',
  width: IntWidth
): PropertyValidator {
  const forms = packedArrayForms(wrapper);
  const codes = intElementCodes(name);
  return markIntSlot(
    shape((key, value, line) => {
      const elements = intArrayElements(forms, value);
      if (elements === null) {
        return propertyError(
          key,
          line,
          `Property '${name}' must be an int array like ${wrapper}(0, 1), Array[int]([0, 1]) or [0, 1], got: ${value}`,
          formatCode(name)
        );
      }
      const bad = badIntElement(name, key, line, elements, codes, width);
      return bad.error ?? bad.truncated;
    }, `int array (${wrapper}(…), Array[int]([…]) or […])`),
    width
  );
}

export const packedArrayCombinators = {
  /**
   * `PackedVector2Array(x, y, x, y, …)`, coordinate pairs through {@link packedTupleArray},
   * whose message shows two pairs. An odd count loads: `parse_value` drops the
   * remainder (variant_parser.cpp:1555). `TSCN_FLOAT_RE` accepts every number
   * Godot writes, such as `4.37114e-08` and `inf_neg`.
   */
  packedVector2Array(name: string): PropertyValidator {
    return packedTupleArray(name, 'PackedVector2Array', 2, 'PackedVector2Array(x, y, …)', '0, 0, 1, 0');
  },

  /**
   * `PackedVector3Array(x, y, z, x, y, z, …)`, an arbitrary-length list of
   * vertex triples. See {@link packedTupleArray} for the shared shape and why
   * a non-multiple-of-3 count is accepted rather than refused.
   */
  packedVector3Array(name: string): PropertyValidator {
    return packedTupleArray(name, 'PackedVector3Array', 3, 'PackedVector3Array(x, y, z, …)');
  },

  /**
   * `PackedColorArray(r, g, b, a, r, g, b, a, …)`, an arbitrary-length list of
   * RGBA quadruples. See {@link packedTupleArray} for the shared shape and why
   * a non-multiple-of-4 count is accepted rather than refused.
   */
  packedColorArray(name: string): PropertyValidator {
    return packedTupleArray(name, 'PackedColorArray', 4, 'PackedColorArray(r, g, b, a, …)');
  },

  /**
   * `PackedFloat32Array(a, b, …)`, a flat list of scalars. `groupSize` is 1: it
   * feeds only the default example, and the body check is element-wise.
   * `example` is each property's own message wording.
   */
  packedFloat32Array(name: string, example: string): PropertyValidator {
    return packedTupleArray(name, 'PackedFloat32Array', 1, 'PackedFloat32Array(x, y, …)', example);
  },

  packedFloat64Array(name: string, example: string): PropertyValidator {
    return packedTupleArray(name, 'PackedFloat64Array', 1, 'PackedFloat64Array(x, y, …)', example);
  },

  // variant_parser.cpp:1430
  packedInt32Array(name: string): PropertyValidator {
    return packedIntArray(name, 'PackedInt32Array', 'int32');
  },

  // `enforced` cites a `TypedArray<PackedInt32Array>` setter, whose elements each hold int32.
  packedInt32Arrays(name: string, opts: { enforced: string }): PropertyValidator {
    const list = scalarCombinators.arrayLiteral(name, { typedAs: 'PackedInt32Array', ...opts });
    const ints = packedIntArray(name, 'PackedInt32Array', 'int32');
    const validator: PropertyValidator = (key, value, line) => {
      const refused = list(key, value, line);
      if (refused) return refused;
      const elements = dropTrailingComma(splitTopLevel(arrayLiteralElements(value)));
      const reports = elements.map((element) => ints(key, element, line)).filter((report) => report !== null);
      return reports.find(({ severity }) => severity === 'error') ?? reports[0] ?? null;
    };
    validator.grounding = list.grounding;
    return markIntSlot(
      accepts(validator, 'Array of PackedInt32Array(i0, i1, …) or bare [i0, i1, …] index lists')
    );
  },

  // variant_parser.cpp:1448
  packedInt64Array(name: string): PropertyValidator {
    return packedIntArray(name, 'PackedInt64Array', 'int64');
  },

  // Base64 above 64 bytes (resource_format_text.cpp:1724-1732), else uint8 elements (variant_parser.cpp:650).
  packedByteArray(name: string): PropertyValidator {
    const codes = intElementCodes(name);
    return markIntSlot(
      shape((key, value, line) => {
        const literal = readPackedByteArrayLiteral(value);
        if (literal.fault === 'not-a-literal') {
          return propertyError(
            key,
            line,
            `Property '${name}' must be a PackedByteArray like PackedByteArray(0, 1) or a base64-quoted PackedByteArray("…"), got: ${value}`,
            formatCode(name)
          );
        }
        if (literal.fault === 'invalid-base64') {
          return propertyError(
            key,
            line,
            `Property '${name}' contains a malformed base64 string: ${literal.body}`,
            formatCode(name)
          );
        }
        if (literal.body === '' || literal.body.startsWith('"')) return null;
        const bad = badIntElement(name, key, line, literal.body, codes, 'uint8');
        return bad.error ?? bad.truncated;
      }, 'PackedByteArray(…), its base64 body PackedByteArray("…"), Array[int]([…]) or […]'),
      'uint8'
    );
  },

  /**
   * `PackedStringArray("a", …)`, or `Array[String](["a"])` and `["a"]`, which `can_convert_strict`
   * converts (variant.cpp:467-473). Format-only: each element must be one TK_STRING
   * (variant_parser.cpp:1526-1529), one trailing comma loads ({@link stringLiteralBodies}), and an
   * empty list is legal. `example` is one quoted element.
   */
  packedStringArray(name: string, example: string): PropertyValidator {
    const code = formatCode(name);
    return shape((key, value, line) => {
      const parsed = packedArrayBody(STRING_ARRAY_FORMS, value);
      if (parsed === null) {
        return propertyError(
          key,
          line,
          `Property '${name}' must be an array of quoted strings like PackedStringArray(${example}), ` +
            `Array[String]([${example}]) or [${example}], got: ${value}`,
          code
        );
      }
      if (stringLiteralBodies(parsed.body) !== null) return null;
      return propertyError(key, line, `Property '${name}' contains a non-string element: ${value}`, code);
    }, 'string array (PackedStringArray(…), Array[String]([…]) or […])');
  },
};
