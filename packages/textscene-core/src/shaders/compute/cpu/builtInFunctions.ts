import type { GlslScalar, GlslShape } from '../../template/glslTypes.js';
import { halfToFloat } from '../../../godot/math/halfFloat.js';
import { degToRad, radToDeg } from '../../../godot/math/math.js';
import { roundEven } from '../../language/glslangCalls.js';
import { floatToHalf, isSignedInteger, laneBits, laneStorer, type Lane, type Value } from './lanes.js';
import { isScalarShape, mapLanePairs, mapLanes, shapeOf } from './operators.js';

/** A built-in on its evaluated arguments, one parameter each. It returns a new value, never an argument. */
export type BuiltIn = (a: Value, b: Value, c: Value, d: Value) => Value;

/** A built-in with `out` parameters: its result, then each `out` value in order. */
export type BuiltInWithOutputs = (a: Value, b: Value) => readonly Value[];

type Unary = (a: number) => number;
type Ternary = (a: number, b: number, c: number) => number;

const BITS = new DataView(new ArrayBuffer(4));

const floatBits = (value: number) => (BITS.setFloat32(0, value), BITS.getUint32(0));
const bitsFloat = (bits: number) => (BITS.setUint32(0, bits >>> 0), BITS.getFloat32(0));

/** `fn` on matching lanes of three operands; a scalar operand stands for each lane of the others. */
function mapLaneTriples<In extends Lane, Out extends Lane>(
  isScalars: readonly boolean[],
  fn: (a: In, b: In, c: In) => Out
): BuiltIn {
  const [isScalarA, isScalarB, isScalarC] = isScalars;
  if (isScalarA && isScalarB && isScalarC) return fn as unknown as BuiltIn;
  const widest = isScalarA ? (isScalarB ? 2 : 1) : 0;
  return (a, b, c) => {
    const width = ((widest === 0 ? a : widest === 1 ? b : c) as Lane[]).length;
    const out = new Array<Out>(width);
    for (let index = 0; index < width; index++)
      out[index] = fn(
        (isScalarA ? a : (a as Lane[])[index]) as In,
        (isScalarB ? b : (b as Lane[])[index]) as In,
        (isScalarC ? c : (c as Lane[])[index]) as In
      );
    return out;
  };
}

const UNARY_FLOAT: Readonly<Record<string, Unary>> = {
  radians: degToRad,
  degrees: radToDeg,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  asinh: Math.asinh,
  acosh: Math.acosh,
  atanh: Math.atanh,
  atan: Math.atan,
  exp: Math.exp,
  log: Math.log,
  exp2: (a) => 2 ** a,
  log2: Math.log2,
  sqrt: Math.sqrt,
  inversesqrt: (a) => 1 / Math.sqrt(a),
  floor: Math.floor,
  ceil: Math.ceil,
  trunc: Math.trunc,
  fract: (a) => a - Math.floor(a),
  round: roundEven,
  roundEven,
};

/** Per scalar kind: `abs`, `sign` and `min`/`max` work on each numeric kind. */
function signed(name: string, scalar: GlslScalar): Unary | undefined {
  if (name === 'abs') return scalar === 'uint' ? (a) => a : Math.abs;
  if (name === 'sign') return (a) => (a > 0 ? 1 : a < 0 ? -1 : a);
  return undefined;
}

// IEEE minNum, as Godot on llvmpipe gives: a NaN operand yields the other operand.
const minNum = (a: number, b: number) => (b < a || Number.isNaN(a) ? b : a);
const maxNum = (a: number, b: number) => (a < b || Number.isNaN(a) ? b : a);
const clamp = (x: number, low: number, high: number) => minNum(maxNum(x, low), high);

const BINARY: Readonly<Record<string, (a: number, b: number) => number>> = {
  pow: (a, b) => a ** b,
  atan: Math.atan2,
  // Each step rounds to a float, as the device runs `OpFMod`: a double remainder differs at large quotients.
  mod: (a, b) => Math.fround(a - Math.fround(b * Math.floor(Math.fround(a / b)))),
  min: minNum,
  max: maxNum,
  step: (edge, x) => (x < edge ? 0 : 1),
  ldexp: (a, b) => a * 2 ** b,
};

const TERNARY: Readonly<Record<string, Ternary>> = {
  clamp,
  mix: (x, y, a) => x * (1 - a) + y * a,
  fma: (a, b, c) => a * b + c,
  smoothstep: (edge0, edge1, x) => {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  },
};

const RELATIONAL: Readonly<Record<string, (a: Lane, b: Lane) => boolean>> = {
  lessThan: (a, b) => a < b,
  lessThanEqual: (a, b) => a <= b,
  greaterThan: (a, b) => a > b,
  greaterThanEqual: (a, b) => a >= b,
  equal: (a, b) => a === b,
  notEqual: (a, b) => a !== b,
};

const lanesOf = (value: Value) => (Array.isArray(value) ? (value as number[]) : [value as number]);

function dot(a: Value, b: Value): number {
  const left = lanesOf(a);
  const right = lanesOf(b);
  let sum = 0;
  for (let index = 0; index < left.length; index++)
    sum = Math.fround(sum + Math.fround(left[index]! * right[index]!));
  return sum;
}

/** `bitfieldExtract`: the sign of an `int` field extends from its top bit. */
function bitfieldExtract(scalar: GlslScalar): Ternary {
  return (value, offset, bits) => {
    if (bits === 0) return 0;
    const field = bits === 32 ? value >>> 0 : (value >>> offset) & ((2 ** bits - 1) >>> 0);
    return isSignedInteger(scalar) ? (field << (32 - bits)) >> (32 - bits) : field >>> 0;
  };
}

function bitfieldInsert(base: number, insert: number, offset: number, bits: number): number {
  if (bits === 0) return base;
  const mask = bits === 32 ? 0xffffffff : ((2 ** bits - 1) << offset) >>> 0;
  return ((base & ~mask) | ((insert << offset) & mask)) >>> 0;
}

function bitfieldReverse(value: number): number {
  let reversed = 0;
  for (let bit = 0; bit < 32; bit++) reversed = (reversed << 1) | ((value >>> bit) & 1);
  return reversed >>> 0;
}

const bitCount = (value: number) => {
  let count = 0;
  for (let bits = value >>> 0; bits; bits &= bits - 1) count++;
  return count;
};

const findLSB = (value: number) => (value === 0 ? -1 : 31 - Math.clz32(value & -value));
/** For a negative `int`, the highest clear bit (GLSL 4.60, 8.8). */
const findMSB = (scalar: GlslScalar): Unary => {
  const isSigned = isSignedInteger(scalar);
  return (value) => {
    const bits = isSigned && value < 0 ? ~value : value;
    return bits === 0 ? -1 : 31 - Math.clz32(bits);
  };
};

const PACKS: Readonly<Record<string, BuiltIn>> = {
  packUnorm2x16: (v) => packed(v as number[], 16, (x) => Math.round(clamp(x, 0, 1) * 65535)),
  packSnorm2x16: (v) => packed(v as number[], 16, (x) => Math.round(clamp(x, -1, 1) * 32767)),
  packUnorm4x8: (v) => packed(v as number[], 8, (x) => Math.round(clamp(x, 0, 1) * 255)),
  packSnorm4x8: (v) => packed(v as number[], 8, (x) => Math.round(clamp(x, -1, 1) * 127)),
  packHalf2x16: (v) => packed(v as number[], 16, floatToHalf),
  unpackUnorm2x16: (v) => unpacked(v as number, 16, (bits) => bits / 65535),
  unpackSnorm2x16: (v) => unpacked(v as number, 16, (bits) => Math.max(((bits << 16) >> 16) / 32767, -1)),
  unpackUnorm4x8: (v) => unpacked(v as number, 8, (bits) => bits / 255),
  unpackSnorm4x8: (v) => unpacked(v as number, 8, (bits) => Math.max(((bits << 24) >> 24) / 127, -1)),
  unpackHalf2x16: (v) => unpacked(v as number, 16, halfToFloat),
  packFloat2x16: (v) => packed(v as number[], 16, floatToHalf),
  unpackFloat2x16: (v) => unpacked(v as number, 16, halfToFloat),
  packUint2x16: (v) => packedHalves(v),
  packInt2x16: (v) => packedHalves(v) | 0,
  unpackUint2x16: (v) => unpacked(v as number, 16, (bits) => bits),
  unpackInt2x16: (v) => unpacked(v as number, 16, (bits) => (bits << 16) >> 16),
};

const packedHalves = (v: Value) => packed(v as number[], 16, (x) => x);

function packed(values: readonly number[], width: number, encode: Unary): number {
  const mask = 2 ** width - 1;
  return values.reduce((word, value, index) => (word | ((encode(value) & mask) << (index * width))) >>> 0, 0);
}

function unpacked(word: number, width: number, decode: Unary): number[] {
  const mask = 2 ** width - 1;
  return Array.from({ length: 32 / width }, (_, index) =>
    Math.fround(decode((word >>> (index * width)) & mask))
  );
}

/** The built-in `name` on `argTypes`, or nothing for one this port does not run. */
export function builtIn(name: string, argTypes: readonly string[], type: string): BuiltIn | undefined {
  const shapes = argTypes.map(shapeOf);
  const scalar = shapes[0]?.scalar ?? 'float';
  const round = laneStorer(scalar);
  const isScalars = shapes.map(isScalarShape);
  const unary = UNARY_FLOAT[name] ?? signed(name, scalar);
  if (unary && argTypes.length === 1) return mapLanes(isScalars[0]!, (lane: number) => round(unary(lane)));
  const binary = BINARY[name];
  if (binary && argTypes.length === 2)
    return mapLanePairs(isScalars[0]!, isScalars[1]!, (x: number, y: number) => round(binary(x, y)));
  if (name === 'mix' && shapes[2]?.scalar === 'bool')
    return mapLaneTriples(isScalars, (left: Lane, right: Lane, select: Lane) => (select ? right : left));
  const ternary = TERNARY[name];
  if (ternary && argTypes.length === 3)
    return mapLaneTriples(isScalars, (x: number, y: number, z: number) => round(ternary(x, y, z)));
  const relational = RELATIONAL[name];
  if (relational) return mapLanePairs(isScalars[0]!, isScalars[1]!, relational);
  return geometric(name, shapes) ?? bitwise(name, shapes, type) ?? PACKS[name];
}

function geometric(name: string, shapes: readonly GlslShape[]): BuiltIn | undefined {
  const round = laneStorer(shapes[0]?.scalar ?? 'float');
  const isScalars = shapes.map(isScalarShape);
  switch (name) {
    case 'any':
      return (v) => (v as boolean[]).some(Boolean);
    case 'all':
      return (v) => (v as boolean[]).every(Boolean);
    case 'not':
      return (v) => (v as boolean[]).map((lane) => !lane);
    case 'isnan':
      return mapLanes(isScalars[0]!, (lane: number) => Number.isNaN(lane));
    case 'isinf':
      return mapLanes(isScalars[0]!, (lane: number) => lane === Infinity || lane === -Infinity);
    case 'dot':
      return (a, b) => round(dot(a, b));
    case 'length':
      return (a) => round(Math.sqrt(dot(a, a)));
    case 'distance': {
      const subtract = mapLanePairs(isScalars[0]!, isScalars[1]!, (x: number, y: number) => round(x - y));
      return (a, b) => {
        const difference = subtract(a, b);
        return round(Math.sqrt(dot(difference, difference)));
      };
    }
    case 'normalize':
      return (a) => {
        const length = Math.sqrt(dot(a, a));
        return mapLanes(isScalars[0]!, (lane: number) => round(lane / length))(a);
      };
    case 'cross':
      return (a, b) => {
        const [x1, y1, z1] = a as number[];
        const [x2, y2, z2] = b as number[];
        return [round(y1! * z2! - y2! * z1!), round(z1! * x2! - z2! * x1!), round(x1! * y2! - x2! * y1!)];
      };
    case 'faceforward': {
      const negate = mapLanes(isScalars[0]!, (lane: number) => round(-lane));
      const copy = mapLanes(isScalars[0]!, (lane: number) => lane);
      return (n, i, reference) => (dot(reference, i) < 0 ? copy(n) : negate(n));
    }
    case 'reflect':
      return (i, n) => {
        const scale = round(2 * dot(n, i));
        return mapLanePairs(isScalars[0]!, isScalars[1]!, (x: number, y: number) => round(x - scale * y))(
          i,
          n
        );
      };
    case 'refract':
      return (i, n, eta) => {
        const cosine = dot(n, i);
        const ratio = eta as number;
        const k = 1 - ratio * ratio * (1 - cosine * cosine);
        if (k < 0) return mapLanes(isScalars[0]!, () => 0)(i);
        const scale = ratio * cosine + Math.sqrt(k);
        return mapLanePairs(isScalars[0]!, isScalars[1]!, (x: number, y: number) =>
          round(ratio * x - scale * y)
        )(i, n);
      };
    default:
      return matrixFunction(name, isScalars, round);
  }
}

function matrixFunction(name: string, isScalars: readonly boolean[], round: Unary): BuiltIn | undefined {
  switch (name) {
    case 'matrixCompMult':
      return mapLanePairs(isScalars[0]!, isScalars[1]!, (x: number, y: number) => round(x * y));
    case 'determinant':
      return (m) => round(determinant(m as number[]));
    case 'inverse':
      return (m) => inverse(m as number[]).map(round);
    default:
      return undefined;
  }
}

/** The indices of a square matrix of `size` that a minor keeps once `removed` goes: the rest, in order. */
const KEPT: readonly (readonly (readonly number[])[])[] = [
  [],
  [],
  [[1], [0]],
  [
    [1, 2],
    [0, 2],
    [0, 1],
  ],
  [
    [1, 2, 3],
    [0, 2, 3],
    [0, 1, 3],
    [0, 1, 2],
  ],
];

/** The lane of `column` and `row` in a column-major matrix of `size` rows. */
const entry = (matrix: readonly number[], size: number, column: number, row: number) =>
  matrix[column * size + row]!;

/** The determinant of the 2x2 of `columns` and `rows`. */
const determinant2 = (
  matrix: readonly number[],
  size: number,
  columns: readonly number[],
  rows: readonly number[]
) =>
  entry(matrix, size, columns[0]!, rows[0]!) * entry(matrix, size, columns[1]!, rows[1]!) -
  entry(matrix, size, columns[1]!, rows[0]!) * entry(matrix, size, columns[0]!, rows[1]!);

/** The determinant of the 3x3 of `columns` and `rows`, expanded along its first row. */
function determinant3(
  matrix: readonly number[],
  size: number,
  columns: readonly number[],
  rows: readonly number[]
): number {
  const rest = rows.slice(1);
  const [first, second, third] = columns as [number, number, number];
  return (
    entry(matrix, size, first, rows[0]!) * determinant2(matrix, size, [second, third], rest) -
    entry(matrix, size, second, rows[0]!) * determinant2(matrix, size, [first, third], rest) +
    entry(matrix, size, third, rows[0]!) * determinant2(matrix, size, [first, second], rest)
  );
}

/** The determinant of the matrix without its `column` and `row`. */
function minorDeterminant(matrix: readonly number[], size: number, column: number, row: number): number {
  const columns = KEPT[size]![column]!;
  const rows = KEPT[size]![row]!;
  if (size === 2) return entry(matrix, size, columns[0]!, rows[0]!);
  return size === 3 ? determinant2(matrix, size, columns, rows) : determinant3(matrix, size, columns, rows);
}

/** A square matrix's size from its lane count: 4, 9 or 16 lanes. */
const sizeOf = (matrix: readonly number[]) => Math.round(Math.sqrt(matrix.length));

function determinant(matrix: readonly number[]): number {
  const size = sizeOf(matrix);
  if (size === 2) return matrix[0]! * matrix[3]! - matrix[2]! * matrix[1]!;
  let sum = 0;
  for (let column = 0; column < size; column++)
    sum += (column % 2 === 0 ? 1 : -1) * matrix[column * size]! * minorDeterminant(matrix, size, column, 0);
  return sum;
}

function inverse(matrix: readonly number[]): number[] {
  const size = sizeOf(matrix);
  const whole = determinant(matrix);
  const out = new Array<number>(matrix.length);
  for (let column = 0; column < size; column++)
    for (let row = 0; row < size; row++) {
      const sign = (column + row) % 2 === 0 ? 1 : -1;
      out[column * size + row] = (sign * minorDeterminant(matrix, size, row, column)) / whole;
    }
  return out;
}

function bitwise(name: string, shapes: readonly GlslShape[], type: string): BuiltIn | undefined {
  const scalar = shapes[0]?.scalar ?? 'float';
  const round = laneStorer(scalar);
  const isScalars = shapes.map(isScalarShape);
  switch (name) {
    case 'floatBitsToUint':
      return mapLanes(isScalars[0]!, floatBits);
    case 'floatBitsToInt':
      return mapLanes(isScalars[0]!, (lane: number) => floatBits(lane) | 0);
    case 'uintBitsToFloat':
    case 'intBitsToFloat':
      return mapLanes(isScalars[0]!, bitsFloat);
    case 'bitCount':
      return mapLanes(isScalars[0]!, (lane: number) => bitCount(laneBits(scalar, lane)));
    case 'halfBitsToInt16':
    case 'float16BitsToInt16':
      return mapLanes(isScalars[0]!, (lane: number) => (floatToHalf(lane) << 16) >> 16);
    case 'halfBitsToUint16':
    case 'float16BitsToUint16':
      return mapLanes(isScalars[0]!, floatToHalf);
    case 'int16BitsToHalf':
    case 'int16BitsToFloat16':
    case 'uint16BitsToHalf':
    case 'uint16BitsToFloat16':
      return mapLanes(isScalars[0]!, (lane: number) => halfToFloat(lane & 0xffff));
    case 'findLSB':
      return mapLanes(isScalars[0]!, findLSB);
    case 'findMSB':
      return mapLanes(isScalars[0]!, findMSB(scalar));
    case 'pack32':
      return (v) => (isSignedInteger(scalar) ? packedHalves(v) | 0 : packedHalves(v));
    case 'unpack16':
      return (v) =>
        unpacked(v as number, 16, isSignedInteger(scalar) ? (bits) => (bits << 16) >> 16 : (bits) => bits);
    case 'bitfieldReverse':
      return mapLanes(isScalars[0]!, (lane: number) => round(bitfieldReverse(lane)));
    case 'bitfieldExtract': {
      const extract = bitfieldExtract(scalar);
      return mapLaneTriples([isScalars[0]!, true, true], extract);
    }
    case 'bitfieldInsert':
      return (base, insert, offset, bits) =>
        mapLanePairs(isScalars[0]!, isScalars[1]!, (a: number, b: number) =>
          round(bitfieldInsert(a, b, offset as number, bits as number))
        )(base, insert);
    case 'transpose':
      return (m) => transposed(m as number[], shapeOf(type).rows);
    case 'outerProduct':
      return (c, r) => (r as number[]).flatMap((right) => (c as number[]).map((left) => round(left * right)));
    default:
      return undefined;
  }
}

/** The transpose of a matrix whose result has `rows` rows: the source's columns. */
function transposed(matrix: readonly number[], rows: number): number[] {
  const columns = matrix.length / rows;
  return Array.from({ length: matrix.length }, (_, lane) => {
    const column = Math.floor(lane / rows);
    const row = lane % rows;
    return matrix[row * columns + column]!;
  });
}

/** How many trailing `out` arguments each of these built-ins writes. */
export const BUILT_IN_OUTPUTS: Readonly<Record<string, number>> = {
  modf: 1,
  frexp: 1,
  uaddCarry: 1,
  usubBorrow: 1,
  umulExtended: 2,
  imulExtended: 2,
};

/** The built-ins that write `out` arguments (GLSL 4.60, 8.3 and 8.8). */
export function builtInWithOutputs(
  name: string,
  argTypes: readonly string[]
): BuiltInWithOutputs | undefined {
  const shapes = argTypes.map(shapeOf);
  const scalar = shapes[0]?.scalar ?? 'float';
  const round = laneStorer(scalar);
  const isScalars = shapes.map(isScalarShape);
  const [isFirstScalar, isSecondScalar] = isScalars as [boolean, boolean];
  switch (name) {
    case 'modf': {
      const truncate = mapLanes(isFirstScalar, Math.trunc);
      const fraction = mapLanePairs(isFirstScalar, isFirstScalar, (a: number, b: number) =>
        Math.fround(a - b)
      );
      return (x) => {
        const whole = truncate(x);
        return [fraction(x, whole), whole];
      };
    }
    case 'frexp': {
      const exponentOf = mapLanes(isFirstScalar, frexpExponent);
      const fraction = mapLanePairs(isFirstScalar, isFirstScalar, (a: number, e: number) =>
        Math.fround(a / 2 ** e)
      );
      return (x) => {
        const exponent = exponentOf(x);
        return [fraction(x, exponent), exponent];
      };
    }
    case 'uaddCarry': {
      const add = mapLanePairs(isFirstScalar, isSecondScalar, (x: number, y: number) => x + y);
      const isShared = isFirstScalar && isSecondScalar;
      const wrap = mapLanes(isShared, (lane: number) => lane >>> 0);
      const carry = mapLanes(isShared, (lane: number) => (lane > 0xffffffff ? 1 : 0));
      return (a, b) => {
        const sum = add(a, b);
        return [wrap(sum), carry(sum)];
      };
    }
    case 'usubBorrow': {
      const subtract = mapLanePairs(isFirstScalar, isSecondScalar, (x: number, y: number) => (x - y) >>> 0);
      const borrow = mapLanePairs(isFirstScalar, isSecondScalar, (x: number, y: number) => (x < y ? 1 : 0));
      return (a, b) => [subtract(a, b), borrow(a, b)];
    }
    case 'umulExtended':
    case 'imulExtended': {
      const wide = (x: number, y: number) =>
        scalar === 'int' ? BigInt(x) * BigInt(y) : BigInt(x >>> 0) * BigInt(y >>> 0);
      const high = mapLanePairs(isFirstScalar, isSecondScalar, (x: number, y: number) =>
        round(Number(BigInt.asIntN(32, wide(x, y) >> 32n)))
      );
      const low = mapLanePairs(isFirstScalar, isSecondScalar, (x: number, y: number) =>
        round(Number(BigInt.asIntN(32, wide(x, y))))
      );
      return (a, b) => [0, high(a, b), low(a, b)];
    }
    default:
      return undefined;
  }
}

/** The exponent `frexp` gives: the fraction lies in [0.5, 1); zero, infinity and NaN give zero. */
function frexpExponent(value: number): number {
  if (value === 0 || !Number.isFinite(value)) return 0;
  return Math.floor(Math.log2(Math.abs(value))) + 1;
}
