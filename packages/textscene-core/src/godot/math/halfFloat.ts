const bits = new DataView(new ArrayBuffer(4));

/**
 * `Math::half_to_float` (math_funcs.h:744): the float of IEEE half bits, NaN significand kept.
 *
 * @canonical The float of a half precision value
 */
export function halfToFloat(half: number): number {
  bits.setUint32(0, halfBitsToFloatBits(half));
  return bits.getFloat32(0);
}

/** `halfbits_to_floatbits` (math_funcs.h:703). */
function halfBitsToFloatBits(half: number): number {
  const sign = (half & 0x8000) << 16;
  const exponent = half & 0x7c00;
  if (exponent === 0x7c00) return (sign + 0x7f800000 + ((half & 0x03ff) << 13)) >>> 0;
  if (exponent !== 0) return (sign + (((half & 0x7fff) + 0x1c000) << 13)) >>> 0;
  let significand = half & 0x03ff;
  if (significand === 0) return sign >>> 0;
  let shift = 0;
  significand <<= 1;
  while ((significand & 0x0400) === 0) {
    significand <<= 1;
    shift++;
  }
  return (sign + ((127 - 15 - shift) << 23) + ((significand & 0x03ff) << 13)) >>> 0;
}

/**
 * `Math::make_half_float` (math_funcs.h:748): truncated bits, and zero below the smallest normal half.
 *
 * @canonical The half precision bits of a float
 */
export function makeHalfFloat(value: number): number {
  bits.setFloat32(0, value);
  const x = bits.getUint32(0);
  const sign = x >>> 31;
  const mantissa = x & 0x7fffff;
  const exponent = (x & 0x7f800000) >>> 0;
  if (exponent >= 0x47800000) {
    const isNan = mantissa !== 0 && exponent === 0x7f800000;
    return (sign << 15) | (0x1f << 10) | ((isNan ? 0x7fffff : 0) >>> 13);
  }
  if (exponent <= 0x38000000) return 0;
  return (sign << 15) | ((exponent - 0x38000000) >>> 13) | (mantissa >>> 13);
}

/**
 * The half precision bits of a float, rounded to nearest even as the GPU converts (Vulkan 1.3, 3.9.2).
 *
 * @canonical The half precision bits of a float, rounded to nearest even
 */
export function roundToHalf(value: number): number {
  bits.setFloat32(0, value);
  const word = bits.getUint32(0);
  const sign = (word >>> 16) & 0x8000;
  const exponent = (word >>> 23) & 0xff;
  const mantissa = word & 0x7fffff;
  if (exponent === 0xff) return sign | 0x7c00 | (mantissa ? 0x200 : 0);
  const halfExponent = exponent - 127 + 15;
  if (halfExponent >= 0x1f) return sign | 0x7c00;
  if (halfExponent <= 0) {
    if (halfExponent < -10) return sign;
    return sign | roundedShift(mantissa | 0x800000, 14 - halfExponent);
  }
  return sign | ((halfExponent << 10) + roundedShift(mantissa, 13));
}

/** `value >> shift`, rounded to nearest even; a carry into the exponent is the right result. */
function roundedShift(value: number, shift: number): number {
  const kept = value >>> shift;
  const rest = value & ((1 << shift) - 1);
  const half = 1 << (shift - 1);
  return rest > half || (rest === half && (kept & 1) === 1) ? kept + 1 : kept;
}
