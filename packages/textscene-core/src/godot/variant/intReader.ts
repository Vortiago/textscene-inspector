/**
 * Variant to fixed-width integer, as the engine converts on a property write (`variant.h:360-377`).
 * `case INT` (`:367-368`) wraps int64 alike on every platform, so a diagnostic can name the stored
 * number. `case FLOAT` (`:369-370`) is undefined out of range, so it cannot ({@link asStoredInt}). The
 * width is a per-slot {@link IntWidth}, and the render path narrows too, so previewer and linter agree.
 * This file reads an integer literal the way the engine stores it for a slot width.
 */

import { parseGodotFloat } from './number.js';
import { scalarSlotValue } from './variantBool.js';
import { INT32_MIN, REPRESENTABLE, ROUND_TRIPS, toInt32, toUint32, toUint8 } from './intWidth.js';
import type { IntWidth } from './intWidth.js';

/** `T(int64)`, the integral conversion, defined for every input in both directions. */
function wrapToWidth(value: number, width: IntWidth): number {
  if (width === 'int32') return toInt32(value);
  if (width === 'uint32') return toUint32(value);
  // Total over the union rather than falling through to int64: a width whose
  // arm is missing is silently un-narrowed, and adding the union member is what
  // compiles green while doing nothing.
  if (width === 'uint8') return toUint8(value);
  return value;
}

/**
 * The tokenizer types a literal FLOAT on a `.` or an exponent
 * (`variant_parser.cpp:442`, `:446-448`), and that choice decides which
 * `_to_int` branch runs. Module level: this is tested once per packed-array
 * element, and a literal in the function would allocate a RegExp for each.
 */
const FLOAT_TYPED = /[.eE]/;

/**
 * A number as the integer an INT slot stores: truncated toward zero, as `T(_data._float)` does.
 * Non-finite reads as NaN: 4.6.3 on x86_64 stores `Vector2i(inf, 8)` (or `-inf`, `inf_neg`, `nan`) as
 * `(-2147483648, 8)` at parse time, but the conversion is undefined and AArch64 saturates the other
 * way, so a diagnostic reports the alteration. No width: {@link toInt32} and {@link toUint32} differ.
 */
function asStoredInt(num: number): number {
  return Number.isFinite(num) ? Math.trunc(num) : NaN;
}

/** The stored integer for a read `asFloat`, or `null` where the tokenizer read nothing. */
function storedOrNull(
  asFloat: number | null,
  literal: string,
  width: IntWidth,
  alwaysFloatBranch: boolean
): number | null {
  return asFloat === null ? null : storedFromFloat(asFloat, literal, width, alwaysFloatBranch);
}

/**
 * A TSCN literal as the integer a Godot constructor argument or header attribute stores: `null` when
 * the tokenizer cannot read it, `NaN` when the conversion is undefined, else the number the engine
 * holds. Not `parseInt`, which reads `2e4` as 2 (Godot stores 20000) and `8abc` as 8 (a format
 * error). A float truncates toward zero (`-5.9` is -5), and the result is narrowed, as setters take
 * `int`. A BOOL is no argument there: a property write reads {@link parseSlotInt}.
 *
 * @canonical An integer from the file
 */
export function parseGodotInt(
  value: string,
  width: IntWidth = 'int32',
  /** See {@link storedFromFloat}. */
  alwaysFloatBranch = false
): number | null {
  // No grammar pre-test or trim: `parseGodotFloat` applies TSCN_FLOAT_RE and trims, and this runs
  // once per packed-array element. `FLOAT_TYPED` looks for `.` or `e`, never whitespace, so the raw
  // text answers it.
  return storedOrNull(parseGodotFloat(value), value, width, alwaysFloatBranch);
}

/**
 * {@link parseGodotInt} for a property write, which converts a BOOL as 1 or 0 (`variant.h:365-366`):
 * `z_index = true` stores 1.
 */
export function parseSlotInt(
  value: string,
  width: IntWidth = 'int32',
  /** See {@link storedFromFloat}. */
  alwaysFloatBranch = false
): number | null {
  return storedOrNull(scalarSlotValue(value), value, width, alwaysFloatBranch);
}

/** Whether the tokenizer typed the literal FLOAT, which picks the `_to_int` branch. */
function isFloatBranch(literal: string, alwaysFloatBranch: boolean): boolean {
  return alwaysFloatBranch || FLOAT_TYPED.test(literal);
}

/**
 * The integer a slot stores, from a float the caller has already read, so a combinator such as
 * `v.int` reads the text once. `literal` picks the `_to_int` branch.
 *
 * An INT literal wraps to the slot's width at any value a double holds exactly: `light_mask =
 * 3000000000` stores -1294967296 and `Vector2i(4294967296, 5)` stores `(0, 5)`. A FLOAT literal
 * converts only inside the width's range, as the C++ conversion is undefined outside it
 * (`seed = 4294967295.0` fits uint32, `-1.0` does not), and `3e9` stores -2147483648 on x86_64 only.
 * Whether the file states this number is {@link isAlteredInt}.
 */
export function storedFromFloat(
  asFloat: number,
  literal: string,
  width: IntWidth = 'int32',
  /**
   * Force the double branch: a `Vector2` holds doubles, so `Vector2(4294967295, 64)` in a `Vector2i`
   * slot converts through `double -> int32`. Measured on 4.6.3: `ItemList.fixed_icon_size` stores
   * `(-2147483648, 64)` for it, where `Vector2i(4294967295, 64)` wraps to `(-1, 64)`.
   */
  alwaysFloatBranch = false
): number {
  const stored = asStoredInt(asFloat);
  // Past 2^53 a double is no longer the int64 the file states: a reader limit, not the engine's.
  if (!Number.isSafeInteger(stored)) return NaN;
  if (isFloatBranch(literal, alwaysFloatBranch)) {
    const [low, high] = REPRESENTABLE[width];
    if (stored < low || stored > high) return NaN;
  }
  return wrapToWidth(stored, width);
}

/** Godot's x86_64 build returns INT32_MIN when narrowing a float outside the signed int32 range. */
export function narrowFloatToInt32(value: number): number {
  const stored = storedFromFloat(value, '', 'int32', true);
  return Number.isNaN(stored) ? INT32_MIN : stored;
}

/**
 * {@link storedFromFloat} for the linter: NaN when the file does not state the number (ADR-0032),
 * so a bound cannot pass it and the alteration finding is the only one reported. `String::to_int`
 * saturates (`ustring.cpp:2650-2658`) and Godot writes either signedness of a 32-bit pattern, so an
 * INT literal inside `ROUND_TRIPS` is a spelling and one outside it is an alteration. A FLOAT literal
 * is stated only inside the width's range.
 */
export function statedFromFloat(
  asFloat: number,
  literal: string,
  width: IntWidth = 'int32',
  /** See {@link storedFromFloat}. */
  alwaysFloatBranch = false
): number {
  const stored = asStoredInt(asFloat);
  if (!Number.isSafeInteger(stored)) return NaN;
  const [low, high] = isFloatBranch(literal, alwaysFloatBranch) ? REPRESENTABLE[width] : ROUND_TRIPS[width];
  return stored < low || stored > high ? NaN : wrapToWidth(stored, width);
}

/** Whether the stored number differs from the one the file states: the finding ADR-0032 reports. */
export function isAlteredInt(
  asFloat: number,
  literal: string,
  width: IntWidth = 'int32',
  /** See {@link storedFromFloat}. */
  alwaysFloatBranch = false
): boolean {
  return Number.isNaN(statedFromFloat(asFloat, literal, width, alwaysFloatBranch));
}
