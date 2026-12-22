import { stringToDouble } from '../string/strtod.js';
import { INT64_MAX, INT64_MIN } from './cInteger.js';

const INT64_MAX_TENTH = INT64_MAX / 10n;
const INT64_SAFE_DIGITS = 18;

/** `parseFloat` agrees with Godot on a text this short with no exponent: a double holds each digit. */
const PARSE_FLOAT_LENGTH = 16;

const EXPONENT = /[eE]/;
const FLOAT_MARK = /[.eE]/;

/** @canonical Whether Godot reads a number token as a FLOAT (variant_parser.cpp:443-448) */
export function isFloatToken(text: string): boolean {
  return FLOAT_MARK.test(text);
}

/**
 * variant_parser.cpp:487-491, ustring.cpp:2651-2668
 * @canonical The signed 64-bit value of an integer token
 */
export function integerToken64(text: string): bigint {
  const negative = text[0] === '-';
  const digitStart = negative || text[0] === '+' ? 1 : 0;
  if (text.length - digitStart <= INT64_SAFE_DIGITS) return BigInt(text);
  let value = 0n;
  for (let i = digitStart; i < text.length; i++) {
    if (value > INT64_MAX_TENTH) return negative ? INT64_MIN : INT64_MAX;
    value = BigInt.asIntN(64, value * 10n + BigInt(text[i]!));
  }
  return negative ? BigInt.asIntN(64, -value) : value;
}

/** @canonical The double a number token gives a FLOAT slot (variant_parser.cpp:487-490) */
export function numberTokenValue(text: string): number {
  if (text.length <= PARSE_FLOAT_LENGTH && !EXPONENT.test(text)) return Number.parseFloat(text);
  return isFloatToken(text) ? stringToDouble(text) : Number(integerToken64(text));
}
