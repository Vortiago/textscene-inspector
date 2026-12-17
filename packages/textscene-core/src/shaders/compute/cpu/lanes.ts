import type { GlslScalar } from '../../template/glslTypes.js';
import { halfToFloat, roundToHalf } from '../../../godot/math/halfFloat.js';
import { toInt16, toInt32, toUint16, toUint32 } from '../../../godot/variant/intWidth.js';

/** A lane of a value: a 32-bit number for the numeric scalars, a boolean for `bool`. */
export type Lane = number | boolean;

/** A lane, or the lanes of a vector or column-major matrix, a struct's members, or an array. */
export type Value = Lane | Value[];

/** The lanes of a scalar or a vector, as `T` where the caller knows the scalar is numeric. */
export const lanesOf = <T extends Lane = Lane>(value: Value): T[] =>
  (Array.isArray(value) ? value : [value]) as T[];

/** The nearest 16-bit float, ties to even, as a number: `f16vec` lanes keep this precision. */
function halfRound(value: number): number {
  return halfToFloat(roundToHalf(value));
}

const toFloat = (value: number) => Math.fround(value);

/** The rounding of a number to a lane of `scalar`: to 32 or 16 bits, or wrapped to 16 or 32 bits. */
export function laneStorer(scalar: GlslScalar): (value: number) => number {
  switch (scalar) {
    case 'float':
      return toFloat;
    case 'float16':
      return halfRound;
    case 'int':
      return toInt32;
    case 'int16':
      return toInt16;
    case 'uint16':
      return toUint16;
    default:
      return toUint32;
  }
}

/** Whether `scalar` is a signed integer, 16 or 32 bits wide. */
export const isSignedInteger = (scalar: GlslScalar): boolean => scalar === 'int' || scalar === 'int16';

/** The bits of an integer lane: a negative 16-bit lane is held sign-extended, so its upper bits are cut. */
export const laneBits = (scalar: GlslScalar, lane: number): number =>
  scalar === 'int16' || scalar === 'uint16' ? toUint16(lane) : lane;

/** A number as a lane of `scalar` holds it. */
const storedLane = (scalar: GlslScalar, value: number): number => laneStorer(scalar)(value);

const isFloat = (scalar: GlslScalar) => scalar === 'float' || scalar === 'float16';

/**
 * A constructor's conversion (GLSL 4.60, 5.4.1).
 * @canonical Convert one GLSL lane between scalar types
 */
export function convertedLane(from: GlslScalar, to: GlslScalar, value: Lane): Lane {
  if (to === 'bool') return typeof value === 'boolean' ? value : value !== 0;
  const number = typeof value === 'boolean' ? (value ? 1 : 0) : value;
  if (isFloat(to)) return storedLane(to, number);
  if (isFloat(from)) return storedLane(to, saturatedInteger(to, number));
  return storedLane(to, number);
}

const INTEGER_RANGE: Readonly<Partial<Record<GlslScalar, readonly [number, number]>>> = {
  int: [-0x80000000, 0x7fffffff],
  uint: [0, 0xffffffff],
  int16: [-0x8000, 0x7fff],
  uint16: [0, 0xffff],
};

/** Vulkan leaves an out-of-range float's integer open: Godot on llvmpipe saturates, and NaN gives 0. */
function saturatedInteger(to: GlslScalar, value: number): number {
  if (Number.isNaN(value)) return 0;
  const [low, high] = INTEGER_RANGE[to] ?? INTEGER_RANGE.int!;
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
  OP_ADD: (a, b) => Math.fround(a + b),
  OP_SUB: (a, b) => Math.fround(a - b),
  OP_MUL: (a, b) => Math.fround(a * b),
  OP_DIV: (a, b) => Math.fround(a / b),
};

const HALF_ARITHMETIC: Readonly<Record<string, Arithmetic>> = {
  OP_ADD: (a, b) => halfRound(a + b),
  OP_SUB: (a, b) => halfRound(a - b),
  OP_MUL: (a, b) => halfRound(a * b),
  OP_DIV: (a, b) => halfRound(a / b),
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

/** A 16-bit integer lane's operation: the 32-bit one, its result wrapped to 16 bits. */
const wrapped = (operations: Readonly<Record<string, Arithmetic>>, store: (value: number) => number) =>
  Object.fromEntries(
    Object.entries(operations).map(([op, operation]) => [
      op,
      (a: number, b: number) => store(operation(a, b)),
    ])
  ) as Readonly<Record<string, Arithmetic>>;

const INT16_ARITHMETIC = wrapped(INT_ARITHMETIC, toInt16);
const UINT16_ARITHMETIC = wrapped(UINT_ARITHMETIC, toUint16);

/** The lane operation of `op` on lanes of `scalar`, its result stored as that scalar holds it. */
export function arithmeticLane(op: string, scalar: GlslScalar): Arithmetic | undefined {
  if (scalar === 'float') return FLOAT_ARITHMETIC[op];
  if (scalar === 'float16') return HALF_ARITHMETIC[op];
  if (scalar === 'int16') return INT16_ARITHMETIC[op];
  if (scalar === 'uint16') return UINT16_ARITHMETIC[op];
  return (scalar === 'int' ? INT_ARITHMETIC : UINT_ARITHMETIC)[op];
}
