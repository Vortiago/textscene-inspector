/**
 * The widths of an integer Variant slot and the C integer casts that Godot's `_to_int<T>` and the
 * font ports share. `intReader.ts` reads a literal at a slot's width.
 */

/** `(int32_t)` of an integer Variant (`variant.h:436`, `variant.cpp:1495-1497`). */
export function toInt32(value: number): number {
  return value | 0;
}

/** `(uint32_t)` of an integer Variant (`variant.h:440`, `variant.cpp:1511-1513`). */
export function toUint32(value: number): number {
  return value >>> 0;
}

/** `(uint8_t)` of an integer Variant (`variant.h:442`, `variant.cpp:1519-1521`). */
export function toUint8(value: number): number {
  return value & 0xff;
}

/**
 * `(int8_t)` of an 8-bit field, such as a font's `FT_Char`.
 *
 * @canonical the C cast of an integer to int8_t
 */
export function toInt8(value: number): number {
  return ((value & 0xff) << 24) >> 24;
}

/**
 * `(int16_t)` of a 16-bit field, for the packed cell streams (`variant.h:437`) and a font's
 * 16-bit values.
 *
 * @canonical the C cast of an integer to int16_t
 */
export function toInt16(value: number): number {
  return ((value & 0xffff) << 16) >> 16;
}

/**
 * `(uint16_t)` of an integer: its low 16 bits.
 *
 * @canonical the C cast of an integer to uint16_t
 */
export function toUint16(value: number): number {
  return value & 0xffff;
}

/** A `PackedByteArray` element: `Vector<uint8_t>` (`variant_parser.cpp:650`). */
const UINT8_MAX = 255;
/** The lowest value an `int32_t` slot holds. */
export const INT32_MIN = -2147483648;
/** The widest value an `int32_t` slot holds; above it only a `uint32_t` can. */
export const INT32_MAX = 2147483647;
/** The widest value a `uint32_t` slot holds. */
export const UINT32_MAX = 4294967295;
/** The int64 values a double holds exactly, so {@link statedFromFloat} stops there. */
const INT64_MIN = Number.MIN_SAFE_INTEGER;
const INT64_MAX = Number.MAX_SAFE_INTEGER;

/**
 * The C++ type on the far side of the write, a per-slot fact: the setter's argument or a container's
 * element type. It decides both the refusal and the narrowing, so it cannot apply afterwards:
 * `uint32_t(4294967295.0)` is defined. Declared on the validator (`intSlot.width`) and at the reader's
 * call site, apart at runtime (ADR-0001). `intSlotWidth.guard.test.ts` holds the pair to one answer.
 */
export type IntWidth = 'uint8' | 'int32' | 'uint32' | 'int64';

/**
 * What a slot of each width holds, the C++ type's own range. A FLOAT literal converts into this and
 * no further, as the conversion is undefined outside it: `uint32_t(4294967295.0)` is defined and
 * `uint32_t(-1.0)` is not.
 */
export const REPRESENTABLE: Record<IntWidth, readonly [number, number]> = {
  uint8: [0, UINT8_MAX],
  int32: [INT32_MIN, INT32_MAX],
  uint32: [0, UINT32_MAX],
  int64: [INT64_MIN, INT64_MAX],
};

/**
 * What a slot of each width round-trips: both spellings of each bit pattern it holds. Godot writes 32
 * bits in either signedness by getter (measured: `Node2D.visibility_layer = -1` writes `4294967295`),
 * so that is no alteration, but `4294967296` is (ADR-0032). `[-2^31, 2^32)` is every 32-bit pattern
 * spelled both ways, so `-3000000000` is outside it as `4294967296` is.
 */
export const ROUND_TRIPS: Record<IntWidth, readonly [number, number]> = {
  // No wider band at byte width: nothing writes the opposite spelling of a byte.
  // `variant_parser.cpp:2408` emits `itos(ptr[i])` off a `const uint8_t *`, so `-1` is an alteration
  // (measured: `PackedByteArray(-1, 0)` stores `[255, 0]`), not a spelling.
  uint8: [0, UINT8_MAX],
  int32: [INT32_MIN, UINT32_MAX],
  uint32: [INT32_MIN, UINT32_MAX],
  int64: [INT64_MIN, INT64_MAX],
};

const INT64_TRUE_MIN = -(2 ** 63);
const INT64_TRUE_LIMIT = 2 ** 63;

/** Whether the float-to-int64 cast is defined (variant.h:369-370). The end 2^63 is past INT64_MAX. */
export function isInInt64(value: number): boolean {
  return value >= INT64_TRUE_MIN && value < INT64_TRUE_LIMIT;
}

/** @canonical The float-to-int64 cast in Godot's x86_64 build (variant.h:369-370). */
export function narrowFloatToInt64(value: number): number {
  return isInInt64(value) ? Math.trunc(value) : INT64_TRUE_MIN;
}
