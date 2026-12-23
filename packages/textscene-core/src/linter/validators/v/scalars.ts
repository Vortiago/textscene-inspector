/**
 * The single-token literals: a boolean, a quoted string, and the `StringName`
 * spelling Godot writes with a leading `&`.
 */

import type { PropertyValidator } from '../../ValidatorRegistry.js';
import type { ParseError } from '../../types.js';
import { propertyError } from '../propertyError.js';
import { createBooleanValidator } from '../commonValidators.js';
import { formatCode } from './codes.js';
import { accepts, shape } from './grounding.js';

import {
  ARRAY_LITERAL_RE,
  DICTIONARY_LITERAL_RE,
  JACKETED_STRING_RE,
  NODE_PATH_LITERAL_RE,
  TYPED_WRAPPER_RE,
  arrayElementType,
  arrayLiteralBody,
  isScriptType,
} from '../../../godot/variant/variantParser.js';
import { unquoteString } from '../../../parser/utils.js';
import { codePointCount } from '../../../godot/string/codePoints.js';
import { dropTrailingComma, splitTopLevel } from '../../../godot/string/string.js';
import { classExists, classInheritanceChain } from '../../../godot/classdb/classBaseTypes.js';
import { readVariant } from '../../../godot/variant/strToVar.js';
import { canAssignTypedElement, canConvertStrict } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE, variantTypeName, variantTypeOfName } from '../../../godot/variant/variantType.js';
import { valueCode } from './codes.js';

/**
 * The text a STRING slot stores from this value, or null when the slot takes
 * none: a jacketed string, or a `NodePath("…")` literal (`variant_parser.cpp:920-939`).
 * STRING converts both strictly (`variant.cpp:582-589`), and
 * `VariantCasterAndValidate` gates the setter on that (`binder_common.h:175`).
 */
function stringSlotText(value: string): string | null {
  if (JACKETED_STRING_RE.test(value)) return unquoteString(value);
  const nodePath = NODE_PATH_LITERAL_RE.exec(value.trim());
  return nodePath ? unquoteString(`"${nodePath[1]!}"`) : null;
}

export const scalarCombinators = {
  /** Boolean (`'true'` | `'false'`). */
  boolean(name: string): PropertyValidator {
    return shape(createBooleanValidator(name, formatCode(name)), 'true or false');
  },

  /**
   * Quoted string `"..."`, or a StringName or NodePath literal the slot converts:
   * `text = &"Hello"` and `text = NodePath("Hello")` both store `Hello`.
   * Used for properties like `Label3D.text` that take TSCN string literals.
   */
  quotedString(name: string): PropertyValidator {
    const code = formatCode(name);
    return shape((key, value, line) => {
      if (stringSlotText(value) === null) {
        return propertyError(key, line, `Property '${name}' must be a quoted string, got: ${value}`, code);
      }
      return null;
    }, 'quoted string, or the &"…" StringName or NodePath("…") it converts');
  },

  // Format only: an entry is any Variant (variant_parser.cpp:1187-1322).
  dictionary(name: string): PropertyValidator {
    const code = formatCode(name);
    return shape((key, value, line) => {
      if (DICTIONARY_LITERAL_RE.test(value.trim())) return null;
      return propertyError(
        key,
        line,
        `Property '${name}' must be a Dictionary literal like {} or { "key": 1 }, got: ${value}`,
        code
      );
    }, 'Dictionary literal ({…} or Dictionary[K, V]({…}))');
  },

  /**
   * A `StringName` property: Godot writes `&"value"`, and the variant text
   * parser also accepts a plain `"value"`.
   */
  stringName(name: string): PropertyValidator {
    const code = formatCode(name);
    return shape((key, value, line) => {
      if (!JACKETED_STRING_RE.test(value)) {
        return propertyError(
          key,
          line,
          `Property '${name}' must be a string, quoted or a StringName literal (&"…"), got: ${value}`,
          code
        );
      }
      return null;
    }, 'quoted string or &"name"');
  },

  /**
   * A string the setter cuts to its first code point: an escaped `…` is one character, and `""` is legal.
   *
   * @param opts.enforced - `file:line` of the `left(1)` that cuts the value, which is
   *   the "silently alters the write" branch of ADR-0032 and so the error tier.
   */
  singleCharacter(name: string, opts: { enforced: string }): PropertyValidator {
    const format = formatCode(name);
    const code = valueCode(name);
    const validator: PropertyValidator = (key, value, line) => {
      const text = stringSlotText(value);
      if (text === null) {
        return propertyError(key, line, `Property '${name}' must be a quoted string, got: ${value}`, format);
      }
      const characters = codePointCount(text);
      if (characters > 1) {
        return propertyError(
          key,
          line,
          `Property '${name}' must be at most one character, got ${characters} characters: "${text}"`,
          code
        );
      }
      return null;
    };
    validator.accepts =
      'quoted string (or the &"…" StringName or NodePath("…") it converts), at most one character';
    validator.grounding = { kind: 'enforced', cite: opts.enforced };
    return validator;
  },

  /**
   * A `Variant::ARRAY` property. Untyped, it takes any `[…]` or `Array[T]([…])`:
   * a `const Array &` setter keeps the array as parsed (`array.cpp:217-227`), so
   * it refuses only what the tokenizer cannot read. `typed` is a slot with an
   * element type, whose refusal of another `T` carries a citation.
   */
  arrayLiteral(name: string, typed?: TypedArraySlot): PropertyValidator {
    const format = formatCode(name);
    const wrapper = typed ? `Array[${typed.typedAs}]([...])` : 'Array[T]([...])';
    const description = `Array literal ([...] or ${wrapper})`;
    const readable = (key: string, value: string, line: number) =>
      ARRAY_LITERAL_RE.test(value) || TYPED_WRAPPER_RE.test(value.trim())
        ? null
        : propertyError(
            key,
            line,
            `Property '${name}' must be an Array literal like [] or ${wrapper}, got: ${value}`,
            format
          );
    if (!typed) return shape(readable, description);
    return typedArrayLiteral(name, typed, readable, description);
  },
};

/** `enforced` cites a `TypedArray<T>` setter (`array.cpp:245`, `:276`), an error. `hinted` warns. */
type TypedArraySlot = { typedAs: string } & (
  { enforced: string; hinted?: never } | { hinted: string; enforced?: never }
);

// A bare setter stores every element, so only an `enforced` slot reads the elements.
function typedArrayLiteral(
  name: string,
  typed: TypedArraySlot,
  readable: (key: string, value: string, line: number) => ParseError | null,
  description: string
): PropertyValidator {
  const cite = typed.enforced ?? typed.hinted!;
  const isEnforced = typed.enforced !== undefined;
  const validator: PropertyValidator = (key, value, line) => {
    const unreadable = readable(key, value, line);
    if (unreadable) return unreadable;
    const other = otherWrapper(value, typed) ?? (isEnforced ? refusedElement(value, typed.typedAs) : null);
    if (other === null) return null;
    return propertyError(
      key,
      line,
      `Property '${name}' holds ${typed.typedAs} elements, got ${other} (${cite})`,
      valueCode(name),
      isEnforced ? 'error' : 'warning'
    );
  };
  validator.grounding = { kind: isEnforced ? 'enforced' : 'hinted', cite };
  return accepts(validator, description);
}

function otherWrapper(value: string, { typedAs, enforced }: TypedArraySlot): string | null {
  const wrapper = arrayElementType(value);
  if (wrapper === null || isRelatedClass(wrapper, typedAs)) return null;
  if (isScriptType(wrapper) && classExists(typedAs)) return null;
  if (enforced !== undefined && isConvertedBuiltin(wrapper, typedAs)) return null;
  return `an Array[${wrapper}]`;
}

// `Array::assign` takes a wrapper class on either side of the element class (array.cpp:232-243).
function isRelatedClass(wrapper: string, element: string): boolean {
  return classInheritanceChain(wrapper).includes(element) || classInheritanceChain(element).includes(wrapper);
}

// array.cpp:267
function isConvertedBuiltin(wrapper: string, element: string): boolean {
  const from = variantTypeOfName(wrapper);
  const to = variantTypeOfName(element);
  return !!from && !!to && canConvertStrict(VARIANT_TYPE[from], VARIANT_TYPE[to]);
}

/** True where each element opens with `T(`, which gives a `T` or fails to parse. A `;` can hide a comma. */
function buildsEachElement(value: string, element: string): boolean {
  if (value.includes(';')) return false;
  const elements = dropTrailingComma(splitTopLevel(arrayLiteralElements(value)));
  return elements.every((text) => text.trimStart().startsWith(`${element}(`));
}

// array.cpp:237-238, :260-261
/** The first alone: one refused element empties the whole array. */
function refusedElement(value: string, element: string): string | null {
  // The parse of 4000 polygons takes 12 ms, on each lint.
  if (buildsEachElement(value, element)) return null;
  const read = readVariant(value, { classExists });
  if (!('value' in read) || read.value.type !== VARIANT_TYPE.ARRAY) return null;
  const builtin = variantTypeOfName(element);
  const target = builtin ? { builtin: VARIANT_TYPE[builtin] } : { className: element };
  const { elements } = read.value;
  const index = elements.findIndex((candidate) => !canAssignTypedElement(candidate, target));
  return index === -1 ? null : `${variantTypeName(elements[index]!.type)} at index ${index}`;
}

/**
 * The raw element text of a value {@link scalarCombinators.arrayLiteral} has
 * already accepted, for a caller that goes on to count or split the elements.
 */
export function arrayLiteralElements(value: string): string {
  return arrayLiteralBody(value) ?? '';
}
