import type { GlslScalar } from '../../template/glslTypes.js';

/** A lane of a value: a 32-bit number for the numeric scalars, a boolean for `bool`. */
export type Lane = number | boolean;

/** One value: a lane, or the lanes of a vector or a column-major matrix, the members of a struct, or an array. */
export type Value = Lane | Value[];

const HALF_BUFFER = new DataView(new ArrayBuffer(4));

/** The nearest 16-bit float, ties to even, as a number: `f16vec` lanes keep this precision. */
export function halfRound(value: number): number {
  return halfToFloat(floatToHalf(value));
}

/** The IEEE half bits of `value`, rounded to nearest even. */
export function floatToHalf(value: number): number {
  HALF_BUFFER.setFloat32(0, value);
  const bits = HALF_BUFFER.getUint32(0);
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff;
  const mantissa = bits & 0x7fffff;
  if (exponent === 0xff) return sign | 0x7c00 | (mantissa ? 0x200 : 0);
  const halfExponent = exponent - 127 + 15;
  if (halfExponent >= 0x1f) return sign | 0x7c00;
  if (halfExponent <= 0) {
    if (halfExponent < -10) return sign;
    const full = mantissa | 0x800000;
    const shift = 14 - halfExponent;
    return sign | roundedShift(full, shift);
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

export function halfToFloat(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >>> 10) & 0x1f;
  const mantissa = bits & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa ? NaN : sign * Infinity;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/** A number as a lane of `scalar` holds it: rounded to 32 or 16 bits, or wrapped to 32 bits. */
export function storedLane(scalar: GlslScalar, value: number): number {
  switch (scalar) {
    case 'float':
      return Math.fround(value);
    case 'float16':
      return halfRound(value);
    case 'int':
      return value | 0;
    default:
      return value >>> 0;
  }
}

const isFloat = (scalar: GlslScalar) => scalar === 'float' || scalar === 'float16';

/**
 * A lane of `from` as `to`, as a constructor converts it (GLSL 4.60, 5.4.1). A float out of the
 * range of an integer has no defined value: this takes the low 32 bits of its truncation.
 */
export function convertedLane(from: GlslScalar, to: GlslScalar, value: Lane): Lane {
  if (to === 'bool') return typeof value === 'boolean' ? value : value !== 0;
  const number = typeof value === 'boolean' ? (value ? 1 : 0) : value;
  if (isFloat(to)) return storedLane(to, number);
  if (isFloat(from)) {
    if (!Number.isFinite(number)) return 0;
    return storedLane(to, Number(BigInt.asIntN(64, BigInt(Math.trunc(number)))));
  }
  return storedLane(to, number);
}

type Arithmetic = (a: number, b: number) => number;

/** Integer division by zero has no defined result; these are glslang's folded values. */
const INT_DIVIDE: Arithmetic = (a, b) => {
  if (b === 0) return a < 0 ? -0x80000000 : 0x7fffffff;
  if (a === -0x80000000 && b === -1) return a;
  return Math.trunc(a / b) | 0;
};

const UINT_DIVIDE: Arithmetic = (a, b) => (b === 0 ? 0xffffffff : Math.trunc(a / b) >>> 0);

/** `%` on a negative operand has no defined result in GLSL: this keeps C's sign of the dividend. */
const INT_MODULO: Arithmetic = (a, b) => (b === 0 || (a === -0x80000000 && b === -1) ? 0 : (a % b) | 0);

const FLOAT_ARITHMETIC: Readonly<Record<string, Arithmetic>> = {
  OP_ADD: (a, b) => a + b,
  OP_SUB: (a, b) => a - b,
  OP_MUL: (a, b) => a * b,
  OP_DIV: (a, b) => a / b,
};

const INT_ARITHMETIC: Readonly<Record<string, Arithmetic>> = {
  OP_ADD: (a, b) => (a + b) | 0,
  OP_SUB: (a, b) => (a - b) | 0,
  OP_MUL: (a, b) => Math.imul(a, b),
  OP_DIV: INT_DIVIDE,
  OP_MOD: INT_MODULO,
  OP_SHIFT_LEFT: (a, b) => a << b,
  OP_SHIFT_RIGHT: (a, b) => a >> b,
  OP_BIT_AND: (a, b) => a & b,
  OP_BIT_OR: (a, b) => a | b,
  OP_BIT_XOR: (a, b) => a ^ b,
};

const UINT_ARITHMETIC: Readonly<Record<string, Arithmetic>> = {
  OP_ADD: (a, b) => (a + b) >>> 0,
  OP_SUB: (a, b) => (a - b) >>> 0,
  OP_MUL: (a, b) => Math.imul(a, b) >>> 0,
  OP_DIV: UINT_DIVIDE,
  OP_MOD: (a, b) => (b === 0 ? 0 : a % b),
  OP_SHIFT_LEFT: (a, b) => (a << b) >>> 0,
  OP_SHIFT_RIGHT: (a, b) => a >>> b,
  OP_BIT_AND: (a, b) => (a & b) >>> 0,
  OP_BIT_OR: (a, b) => (a | b) >>> 0,
  OP_BIT_XOR: (a, b) => (a ^ b) >>> 0,
};

/** The lane operation of `op` on lanes of `scalar`, its result stored as that scalar holds it. */
export function arithmeticLane(op: string, scalar: GlslScalar): Arithmetic | undefined {
  if (isFloat(scalar)) {
    const operation = FLOAT_ARITHMETIC[op];
    return operation && ((a, b) => storedLane(scalar, operation(a, b)));
  }
  return (scalar === 'int' ? INT_ARITHMETIC : UINT_ARITHMETIC)[op];
}

/** `round` may pick either way at .5; Vulkan devices round to even, as `roundEven` must. */
export function roundEven(a: number): number {
  const floor = Math.floor(a);
  const rest = a - floor;
  if (rest !== 0.5) return Math.round(a);
  return floor % 2 === 0 ? floor : floor + 1;
}
