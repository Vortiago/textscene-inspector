/** `String`'s parsing behaviour, as the engine defines it. */

import { toInt32, toUint32 } from '../variant/intWidth.js';

/**
 * The spelling `String::is_valid_int()` accepts: an optional sign, then digits. `[+-]?`, not `-?`: Godot reads a leading `+`.
 * Not `to_int()`, which skips non-digits (`ustring.cpp:2267-2301`, {@link stringToInt}): the parse a class uses decides
 * whether a non-numeric index is dropped or lands, so never swap them (see `indexedFamilyValidator`'s `indexParse` option).
 * The source is separate so `godot/classdb/indexedKey.ts` embeds it rather than copy it. No `g` flag: `.test()` stays stateless.
 */
export const IS_VALID_INT_SOURCE = String.raw`[+-]?\d+`;
export const IS_VALID_INT_RE = new RegExp(`^${IS_VALID_INT_SOURCE}$`);

/** A string body as the tokenizer scans it, `\` taking any next character (`variant_parser.cpp:276`). */
export const STRING_BODY_SOURCE = String.raw`(?:[^"\\]|\\[\s\S])*`;

/** One `"…"` string literal as the tokenizer scans it. */
export const STRING_LITERAL_SOURCE = `"${STRING_BODY_SOURCE}"`;

/**
 * The text inside a serialised `String`, `StringName` or `NodePath` literal. Godot 4 writes a bare StringName with `&` and
 * a bare NodePath with `^` (`variant_parser.cpp`'s `write`), so `&"spin"` and `"walk"` are both plain names to compare.
 * Only a matched outer pair comes off: `" default "` keeps its spaces, because `set_animation` compares the contents.
 * A value that was never quoted comes back trimmed and otherwise untouched.
 */
export function literalText(raw: string): string {
  const bare = raw.trim().replace(/^[&^]/, '');
  const quoted = /^(["'])([\s\S]*)\1$/.exec(bare);
  return quoted ? quoted[2]! : bare;
}

/**
 * `text` as Godot writes a `String` value: in quotes, with its backslashes and quotes escaped
 * (`String::c_escape_multiline`, ustring.cpp:4493-4499, written by variant_parser.cpp:2033).
 */
export function stringLiteral(text: string): string {
  return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

/**
 * Depth- and quote-aware split of a bracket body's top-level comma-separated elements. Empty input yields no elements.
 * `(`, `[` and `{` open a level and `)`, `]` and `}` close one, because Godot's writer nests the kinds interchangeably
 * (`Array[NodePath]([NodePath("a"), NodePath("b")])`). Inside a quoted run a backslash escapes the next character.
 */
export function splitTopLevel(body: string): string[] {
  const trimmed = body.trim();
  if (trimmed === '') return [];
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inQuote) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === '"') inQuote = false;
      continue;
    }
    if (c === '"') {
      inQuote = true;
    } else if (c === '(' || c === '[' || c === '{') {
      depth++;
    } else if (c === ')' || c === ']' || c === '}') {
      depth--;
    } else if (c === ',' && depth === 0) {
      parts.push(trimmed.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(trimmed.slice(start));
  return parts.map((p) => p.trim());
}

/**
 * Drops the empty element a trailing comma leaves. `_parse_array` returns on `]` before it asks
 * for a comma or a value (variant_parser.cpp:1658-1662), so `[1, 2,]` holds 2 elements. Only one
 * trailing empty counts: an interior `,,` fails `parse_value` (:1673-1676). Every bracket-array
 * validator needs this, or it rejects a comma Godot accepts.
 */
export function dropTrailingComma(parts: string[]): string[] {
  return parts.length > 1 && parts[parts.length - 1] === '' ? parts.slice(0, -1) : parts;
}

/** The highest code `String::strip_edges` strips: every control character and the space (`ustring.cpp:4076`). */
const STRIPPED_MAX_CODE = 32;

/** `String::strip_edges`: every character up to 32 goes from each end, and nothing else (`ustring.cpp:4070-4099`). */
export function stripEdges(text: string): string {
  let begin = 0;
  let end = text.length;
  while (begin < end && text.charCodeAt(begin) <= STRIPPED_MAX_CODE) begin++;
  while (end > begin && text.charCodeAt(end - 1) <= STRIPPED_MAX_CODE) end--;
  return text.slice(begin, end);
}

/** `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`). */
export function rstrip(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/** A value that is exactly one `"…"` literal and nothing else. No `g` flag: `.test()` stays stateless. */
export const STRING_LITERAL_RE = new RegExp(`^${STRING_LITERAL_SOURCE}$`);

/**
 * The body of each `"…"` element of a comma list, escapes still as written, or null when any
 * element is not one whole literal. An empty list is `[]`. One trailing comma is legal, as in
 * `_parse_array`: the `PackedStringArray(…)` loop also closes on it (variant_parser.cpp:1522-1525).
 */
export function stringLiteralBodies(list: string): string[] | null {
  const bodies: string[] = [];
  for (const element of dropTrailingComma(splitTopLevel(list))) {
    if (!STRING_LITERAL_RE.test(element)) return null;
    bodies.push(element.slice(1, -1));
  }
  return bodies;
}

const ZERO = '0'.charCodeAt(0);
const SEVEN = '7'.charCodeAt(0);
const EIGHT = '8'.charCodeAt(0);
const NINE = '9'.charCodeAt(0);
const MINUS = '-'.charCodeAt(0);

const INT64_MAX = (1n << 63n) - 1n;
const INT64_MIN = -(1n << 63n);
/** `INT64_MAX / 10`, the bound `_to_int`'s overflow test compares against (`ustring.cpp:2283`). */
const INT64_MAX_TENTH = INT64_MAX / 10n;
/** `_to_int` tests for overflow only past 18 digits (`if (unlikely(digits > 18))`, `:2282`). */
const UNCHECKED_DIGITS = 18;
/** The digit count is a `uint8_t digits` (`:2275`), so `++digits` wraps to 0 after 255. */
const DIGIT_COUNT_MASK = 0xff;

/**
 * `String::to_int()` (`ustring.cpp:2303-2311`) as the int64 it returns. It skips a character it
 * cannot use (`:2280-2293`), so `"x"` is 0 and `"a1b2"` is 12, and it stops at the first `.`.
 */
export function stringToInt64(text: string): bigint {
  // `if (length() == 0) return 0` (`:2304-2306`).
  if (text.length === 0) return 0n;
  const dot = text.indexOf('.');
  const to = dot >= 0 ? dot : text.length;
  let integer = 0n;
  let digits = 0;
  let positive = true;
  for (let i = 0; i < to; i++) {
    const code = text.charCodeAt(i);
    if (code >= ZERO && code <= NINE) {
      if (digits > UNCHECKED_DIGITS) {
        const overflow =
          integer > INT64_MAX_TENTH ||
          (integer === INT64_MAX_TENTH && (positive ? code > SEVEN : code > EIGHT));
        if (overflow) return positive ? INT64_MAX : INT64_MIN;
      }
      // `uint64_t integer` (`:2274`): while the wrapped count is 18 or less nothing is tested, and
      // the product wraps modulo 2^64 as the engine's does.
      integer = BigInt.asUintN(64, integer * 10n + BigInt(code - ZERO));
      digits = (digits + 1) & DIGIT_COUNT_MASK;
    } else if (integer === 0n && code === MINUS) {
      // A flip, not a leading-sign rule (`:2291-2292`): `"a-1"` is -1, `"--1"` is 1 and `"1-2"` is 12.
      positive = !positive;
    }
  }
  // `int64_t(integer)` and `int64_t(integer * uint64_t(-1))` (`:2296-2300`) wrap modulo 2^64, so a
  // 19-digit value past INT64_MAX, which the overflow test never sees, comes back negative.
  return BigInt.asIntN(64, positive ? integer : -integer);
}

/** A clean spelling of at most 15 digits: `to_int` reads its value, which a double holds. */
const EXACT_DOUBLE_INT_RE = /^[+-]?\d{1,15}$/;

/**
 * `String::to_int()` as the `int` or `uint32_t` a caller stores it in. Each indexed `_set` does
 * `int which = ….to_int()` (`property_list_helper.cpp:57`, `bone_twist_disperser_3d.cpp:37`), and
 * `skeleton_3d.cpp:82` a `uint32_t`. The narrowing keeps the low 32 bits, so `4294967296` is 0 and
 * `2147483648` is -2147483648. Always a safe integer, never NaN.
 */
export function stringToInt(text: string, width: 'int32' | 'uint32' = 'int32'): number {
  if (EXACT_DOUBLE_INT_RE.test(text)) {
    // Both narrowings are exact below 2^53, and each maps `-0` to the engine's one zero.
    const value = Number(text);
    return width === 'int32' ? toInt32(value) : toUint32(value);
  }
  // int64 to `int` is implementation-defined before C++20: GCC, at `-std=gnu++17`
  // (SConstruct:891), keeps it modulo 2^32. To `uint32_t` it is modular by the standard.
  const value = stringToInt64(text);
  return Number(width === 'int32' ? BigInt.asIntN(32, value) : BigInt.asUintN(32, value));
}

/**
 * The body of a `res://` path: every character `String::is_valid_filename` allows in a file name,
 * with `/` kept as the separator (`core/string/ustring.cpp:4927`). A space and a parenthesis stay in.
 * A source without anchors, so a caller embeds it.
 */
export const RES_PATH_BODY_SOURCE = String.raw`[^:\\?*"|%<>]+`;

/**
 * `String::simplify_path()` (`core/string/ustring.cpp:4152-4210`) for the `scheme://` form of every `.tscn` resource address.
 * Godot splits the drive (ASCII alphanumerics then `://`) off the front and rebuilds the rest from its non-empty parts, so a
 * run of slashes collapses to one and `res:///addons/...` resolves. It leaves `.`/`..` alone: removing `..` without the
 * drive's own root would change which file a path names.
 */
export function simplifyResPath(path: string): string {
  const separator = path.indexOf('://');
  // `p > 0` plus the all-alphanumeric check (`:4159-4167`): `://x` has no
  // drive at all, and neither does a scheme carrying punctuation.
  if (separator <= 0 || !/^[A-Za-z0-9]+$/.test(path.slice(0, separator))) return path;
  const drive = path.slice(0, separator + 3);
  const rest = path.slice(separator + 3);
  return (
    drive +
    rest
      .split('/')
      .filter((part) => part !== '')
      .join('/')
  );
}

/** `String::is_absolute_path()` (`core/string/ustring.cpp:4287-4295`): a leading slash, or a `:/` or `:\\` anywhere. */
export const isAbsolutePath = (path: string) =>
  /^[/\\]/.test(path) || (path.length > 1 && /:[/\\]/.test(path));

/** The drive `simplify_path` sets aside: a `scheme://`, a `//` or `\\\\` network share, a lone slash or a `C:/` (`ustring.cpp:4156-4185`). */
function driveOf(path: string): string {
  const schemeEnd = path.indexOf('://');
  if (schemeEnd > 0 && /^[A-Za-z0-9]+$/.test(path.slice(0, schemeEnd))) return path.slice(0, schemeEnd + 3);
  if (/^(\/\/|\\\\)/.test(path)) return path.slice(0, 2);
  if (/^[/\\]/.test(path)) return path.slice(0, 1);
  const colon = path.search(/:[/\\]/);
  return colon !== -1 && colon < path.indexOf('/') ? path.slice(0, colon + 2) : '';
}

/**
 * `String::simplify_path()` (`core/string/ustring.cpp:4152-4231`): the drive stays in front, `\` reads as `/`, a run of
 * slashes collapses, a `.` part goes and a `..` removes the part before it. A `..` with no part to remove stays, except
 * first in an absolute path that does not start with `res://`, where it goes.
 */
export function simplifyPath(path: string): string {
  const drive = driveOf(path);
  const dropsLeadingParent = isAbsolutePath(path) && !path.startsWith('res://');
  const parts: string[] = [];
  for (const part of path.slice(drive.length).replaceAll('\\', '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
    else if (!(dropsLeadingParent && parts.length === 0)) parts.push(part);
  }
  return drive + parts.join('/');
}

// built_in_strtod captures an incomplete exponent separately from a missing one (ustring.cpp:2429-2540).
const FLOAT_PREFIX = /^[ \t\n]*([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?)(\d*))?/;
const POWERS_OF_TEN = [10, 100, 1e4, 1e8, 1e16, 1e32, 1e64, 1e128, 1e256];

/** String::to_float (ustring.cpp:2680-2685), with the renderer's zero fallback on nonfinite results. */
export function stringToFloat(text: string): number {
  const result = stringToDouble(text);
  return Number.isFinite(result) ? result : 0;
}

/** @canonical Read a StringBuffer as a double, including overflow (string_buffer.h:154-156). */
export function stringToDouble(text: string): number {
  const [, sign, whole = '', decimals = '', exponentSign, exponent] = FLOAT_PREFIX.exec(text)!;
  const digits = whole.slice(0, 18) + decimals.slice(0, Math.max(0, 18 - whole.length));
  if (!digits) return 0;

  // Godot combines two integers of at most nine digits each (ustring.cpp:2484-2510).
  const high = Number(digits.slice(0, -9));
  const low = Number(digits.slice(-9));
  const mantissa = (sign === '-' ? -1 : 1) * (1e9 * high + low);
  if (exponent === '') return mantissa;

  // The 4.6.3 binary accumulates the exponent in an int and wraps once per digit.
  let power = 0;
  for (const digit of exponent ?? '') power = toInt32(10 * power + digit.charCodeAt(0) - 48);
  const shift = toInt32(whole.length - digits.length + (exponentSign === '-' ? -power : power));
  let magnitude = Math.min(511, Math.abs(shift));
  let scale = 1;
  for (let i = 0; magnitude; i++, magnitude >>= 1) {
    if (magnitude & 1) scale *= POWERS_OF_TEN[i]!;
  }
  return shift < 0 ? mantissa / scale : mantissa * scale;
}

/**
 * `path.get_file().get_basename()` (`ustring.cpp:5028-5035`, `:5136-5143`): the name after the last
 * `/` or `\`, less its last extension.
 */
export function fileBaseName(path: string): string {
  const file = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = file.lastIndexOf('.');
  return dot < 0 ? file : file.slice(0, dot);
}

/** The characters `String::validate_filename` replaces (`ustring.cpp:4927`). */
const INVALID_FILENAME_CHARACTERS = /[:/\\?*"|%<>]/g;

/** `String::validate_filename` (`ustring.cpp:4947-4953`): stripped edges, each invalid character an underscore. */
export function validateFilename(name: string): string {
  return stripEdges(name).replace(INVALID_FILENAME_CHARACTERS, '_');
}

/**
 * `String::get_base_dir` (`ustring.cpp:4967-5026`): the path up to its last `/` or `\`, keeping the
 * root a scheme (`res://`), a drive (`C:/`), a network share (`//server/share/`) or `/` names.
 */
export function getBaseDir(path: string): string {
  const rootEnd = pathRootEnd(path);
  const base = path.slice(0, rootEnd);
  const rest = path.slice(rootEnd);
  const separator = Math.max(rest.lastIndexOf('/'), rest.lastIndexOf('\\'));
  return separator === -1 ? base : base + rest.slice(0, separator);
}

/** Where the root of `path` ends, as `get_base_dir` finds it (`ustring.cpp:4968-5009`), or 0. */
function pathRootEnd(path: string): number {
  const scheme = path.indexOf('://');
  if (scheme !== -1) return scheme + 3;
  const drive = indexOfEither(path, ':/', ':\\');
  if (drive !== -1) return drive + 2;
  if (path.startsWith('//') || path.startsWith('\\\\')) return networkShareRootEnd(path);
  return path.startsWith('/') ? 1 : 0;
}

/** The end of a `//server/share/` root, or 0 when the share has no closing separator (`:4988-5002`). */
function networkShareRootEnd(path: string): number {
  const server = indexOfEither(path, '/', '\\', 2);
  const share = indexOfEither(path, '/', '\\', server + 1);
  return share === -1 ? 0 : share + 1;
}

/** The first `first` from `from`, else the first `second`, as `get_base_dir` searches. */
function indexOfEither(path: string, first: string, second: string, from = 0): number {
  const found = path.indexOf(first, from);
  return found === -1 ? path.indexOf(second, from) : found;
}

/** `String::path_join` (`ustring.cpp:5046-5054`): one `/` between the two, unless one side has it. */
export function pathJoin(base: string, file: string): string {
  if (base === '') return file;
  return base.endsWith('/') || file.startsWith('/') ? base + file : `${base}/${file}`;
}
