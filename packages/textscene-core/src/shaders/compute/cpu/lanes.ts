import type { GlslScalar } from '../../template/glslTypes.js';

/** A lane of a value: a 32-bit number for the numeric scalars, a boolean for `bool`. */
export type Lane = number | boolean;

/** A lane, or the lanes of a vector or column-major matrix, a struct's members, or an array. */
export type Value = Lane | Value[];

const HALF_BUFFER = new DataView(new ArrayBuffer(4));

/** The nearest 16-bit float, ties to even, as a number: `f16vec` lanes keep this precision. */
function halfRound(value: number): number {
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

/** A constructor's conversion (GLSL 4.60, 5.4.1). */
export function convertedLane(from: GlslScalar, to: GlslScalar, value: Lane): Lane {
  if (to === 'bool') return typeof value === 'boolean' ? value : value !== 0;
  const number = typeof value === 'boolean' ? (value ? 1 : 0) : value;
  if (isFloat(to)) return storedLane(to, number);
  if (isFloat(from)) return storedLane(to, saturatedInteger(to, number));
  return storedLane(to, number);
}

/** Vulkan leaves an out-of-range float's integer open: Godot on llvmpipe saturates, and NaN gives 0. */
function saturatedInteger(to: GlslScalar, value: number): number {
  if (Number.isNaN(value)) return 0;
  const [low, high] = to === 'uint' ? [0, 0xffffffff] : [-0x80000000, 0x7fffffff];
  return Math.min(Math.max(Math.trunc(value), low), high);
}

type Arithmetic = (a: number, b: number) => number;

/** Vulkan leaves division by zero open: these are Godot's results on llvmpipe. */
const INT_DIVIDE: Arithmetic = (a, b) => {
  if (b === 0) return 0;
  if (a === -0x80000000 && b === -1) return a;
  return Math.trunc(a / b) | 0;
};

const UINT_DIVIDE: Arithmetic = (a, b) => (b === 0 ? 0xffffffff : Math.trunc(a / b) >>> 0);

/** glslang emits `%` as `OpSMod`, whose result takes the divisor's sign; by zero it gives -1 on llvmpipe. */
const INT_MODULO: Arithmetic = (a, b) => {
  if (b === 0) return -1;
  if (a === -0x80000000 && b === -1) return 0;
  const remainder = a % b;
  return remainder !== 0 && remainder < 0 !== b < 0 ? remainder + b : remainder;
};

const UINT_MODULO: Arithmetic = (a, b) => (b === 0 ? 0xffffffff : a % b);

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
  OP_MOD: UINT_MODULO,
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
