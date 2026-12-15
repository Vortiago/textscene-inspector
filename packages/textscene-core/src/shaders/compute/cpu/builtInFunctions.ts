import type { GlslScalar } from '../../template/glslTypes.js';
import { halfToFloat } from '../../../godot/math/halfFloat.js';
import { roundEven } from '../../language/glslangCalls.js';
import { floatToHalf, storedLane, type Lane, type Value } from './lanes.js';
import { eachLane, eachLanePair, shapeOf } from './operators.js';

/** A built-in function on its evaluated arguments. */
export type BuiltIn = (args: readonly Value[]) => Value;

/** A built-in with `out` parameters: its result, then each `out` value in order. */
export type BuiltInWithOutputs = (args: readonly Value[]) => readonly Value[];

type Unary = (a: number) => number;
type Ternary = (a: number, b: number, c: number) => number;

const BITS = new DataView(new ArrayBuffer(4));

const floatBits = (value: number) => (BITS.setFloat32(0, value), BITS.getUint32(0));
const bitsFloat = (bits: number) => (BITS.setUint32(0, bits >>> 0), BITS.getFloat32(0));

function eachLaneTriple(a: Value, b: Value, c: Value, fn: (a: Lane, b: Lane, c: Lane) => Lane): Value {
  const width = [a, b, c].find(Array.isArray)?.length;
  if (width === undefined) return fn(a as Lane, b as Lane, c as Lane);
  const laneOf = (value: Value, index: number) => (Array.isArray(value) ? value[index] : value) as Lane;
  return Array.from({ length: width }, (_, index) =>
    fn(laneOf(a, index), laneOf(b, index), laneOf(c, index))
  );
}

const lanes = (value: Value) => (Array.isArray(value) ? (value as number[]) : [value as number]);

const UNARY_FLOAT: Readonly<Record<string, Unary>> = {
  radians: (a) => (a * Math.PI) / 180,
  degrees: (a) => (a * 180) / Math.PI,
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

const dot = (a: Value, b: Value) =>
  lanes(a).reduce((sum, lane, index) => Math.fround(sum + Math.fround(lane * lanes(b)[index]!)), 0);

/** `bitfieldExtract`: the sign of an `int` field extends from its top bit. */
function bitfieldExtract(scalar: GlslScalar): Ternary {
  return (value, offset, bits) => {
    if (bits === 0) return 0;
    const field = bits === 32 ? value >>> 0 : (value >>> offset) & ((2 ** bits - 1) >>> 0);
    return scalar === 'int' ? (field << (32 - bits)) >> (32 - bits) : field >>> 0;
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
const findMSB = (scalar: GlslScalar) => (value: number) => {
  const bits = scalar === 'int' && value < 0 ? ~value : value;
  return bits === 0 ? -1 : 31 - Math.clz32(bits);
};

const PACKS: Readonly<Record<string, BuiltIn>> = {
  packUnorm2x16: ([v]) => packed(lanes(v!), 16, (x) => Math.round(clamp(x, 0, 1) * 65535)),
  packSnorm2x16: ([v]) => packed(lanes(v!), 16, (x) => Math.round(clamp(x, -1, 1) * 32767)),
  packUnorm4x8: ([v]) => packed(lanes(v!), 8, (x) => Math.round(clamp(x, 0, 1) * 255)),
  packSnorm4x8: ([v]) => packed(lanes(v!), 8, (x) => Math.round(clamp(x, -1, 1) * 127)),
  packHalf2x16: ([v]) => packed(lanes(v!), 16, floatToHalf),
  unpackUnorm2x16: ([v]) => unpacked(v as number, 16, (bits) => bits / 65535),
  unpackSnorm2x16: ([v]) => unpacked(v as number, 16, (bits) => Math.max(((bits << 16) >> 16) / 32767, -1)),
  unpackUnorm4x8: ([v]) => unpacked(v as number, 8, (bits) => bits / 255),
  unpackSnorm4x8: ([v]) => unpacked(v as number, 8, (bits) => Math.max(((bits << 24) >> 24) / 127, -1)),
  unpackHalf2x16: ([v]) => unpacked(v as number, 16, halfToFloat),
};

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
  const scalar = argTypes[0] === undefined ? 'float' : shapeOf(argTypes[0]).scalar;
  const round = (value: number) => storedLane(scalar, value);
  const unary = UNARY_FLOAT[name] ?? signed(name, scalar);
  if (unary && argTypes.length === 1) return ([a]) => eachLane(a!, (lane) => round(unary(lane as number)));
  const binary = BINARY[name];
  if (binary && argTypes.length === 2)
    return ([a, b]) => eachLanePair(a!, b!, (x, y) => round(binary(x as number, y as number)));
  if (name === 'mix' && argTypes[2] && shapeOf(argTypes[2]).scalar === 'bool')
    return ([x, y, a]) => eachLaneTriple(x!, y!, a!, (left, right, select) => (select ? right : left));
  const ternary = TERNARY[name];
  if (ternary && argTypes.length === 3)
    return ([a, b, c]) =>
      eachLaneTriple(a!, b!, c!, (x, y, z) => round(ternary(x as number, y as number, z as number)));
  const relational = RELATIONAL[name];
  if (relational) return ([a, b]) => eachLanePair(a!, b!, relational);
  return geometric(name, scalar) ?? bitwise(name, scalar, type) ?? PACKS[name];
}

function geometric(name: string, scalar: GlslScalar): BuiltIn | undefined {
  const round = (value: number) => storedLane(scalar, value);
  switch (name) {
    case 'any':
      return ([v]) => (v as boolean[]).some(Boolean);
    case 'all':
      return ([v]) => (v as boolean[]).every(Boolean);
    case 'not':
      return ([v]) => (v as boolean[]).map((lane) => !lane);
    case 'isnan':
      return ([v]) => eachLane(v!, (lane) => Number.isNaN(lane));
    case 'isinf':
      return ([v]) => eachLane(v!, (lane) => lane === Infinity || lane === -Infinity);
    case 'dot':
      return ([a, b]) => dot(a!, b!);
    case 'length':
      return ([a]) => round(Math.sqrt(dot(a!, a!)));
    case 'distance':
      return ([a, b]) => {
        const difference = eachLanePair(a!, b!, (x, y) => round((x as number) - (y as number)));
        return round(Math.sqrt(dot(difference, difference)));
      };
    case 'normalize':
      return ([a]) => {
        const length = Math.sqrt(dot(a!, a!));
        return eachLane(a!, (lane) => round((lane as number) / length));
      };
    case 'cross':
      return ([a, b]) => {
        const [x1, y1, z1] = lanes(a!);
        const [x2, y2, z2] = lanes(b!);
        return [round(y1! * z2! - y2! * z1!), round(z1! * x2! - z2! * x1!), round(x1! * y2! - x2! * y1!)];
      };
    case 'faceforward':
      return ([n, i, reference]) =>
        dot(reference!, i!) < 0 ? n! : eachLane(n!, (lane) => round(-(lane as number)));
    case 'reflect':
      return ([i, n]) => {
        const scale = round(2 * dot(n!, i!));
        return eachLanePair(i!, n!, (x, y) => round((x as number) - scale * (y as number)));
      };
    case 'refract':
      return ([i, n, eta]) => {
        const cosine = dot(n!, i!);
        const ratio = eta as number;
        const k = 1 - ratio * ratio * (1 - cosine * cosine);
        if (k < 0) return eachLane(i!, () => 0);
        const scale = ratio * cosine + Math.sqrt(k);
        return eachLanePair(i!, n!, (x, y) => round(ratio * (x as number) - scale * (y as number)));
      };
    default:
      return matrixFunction(name);
  }
}

function matrixFunction(name: string): BuiltIn | undefined {
  switch (name) {
    case 'matrixCompMult':
      return ([a, b]) => eachLanePair(a!, b!, (x, y) => Math.fround((x as number) * (y as number)));
    case 'determinant':
      return ([m]) => Math.fround(determinant(lanes(m!)));
    case 'inverse':
      return ([m]) => inverse(lanes(m!)).map(Math.fround);
    default:
      return undefined;
  }
}

/** A square matrix's size from its lane count: 4, 9 or 16 lanes. */
const sizeOf = (matrix: readonly number[]) => Math.round(Math.sqrt(matrix.length));

function minor(matrix: readonly number[], size: number, column: number, row: number): number[] {
  const out: number[] = [];
  for (let c = 0; c < size; c++)
    for (let r = 0; r < size; r++) if (c !== column && r !== row) out.push(matrix[c * size + r]!);
  return out;
}

function determinant(matrix: readonly number[]): number {
  const size = sizeOf(matrix);
  if (size === 1) return matrix[0]!;
  let sum = 0;
  for (let column = 0; column < size; column++)
    sum += (column % 2 === 0 ? 1 : -1) * matrix[column * size]! * determinant(minor(matrix, size, column, 0));
  return sum;
}

function inverse(matrix: readonly number[]): number[] {
  const size = sizeOf(matrix);
  const whole = determinant(matrix);
  return Array.from({ length: matrix.length }, (_, lane) => {
    const column = Math.floor(lane / size);
    const row = lane % size;
    const sign = (column + row) % 2 === 0 ? 1 : -1;
    return (sign * determinant(minor(matrix, size, row, column))) / whole;
  });
}

function bitwise(name: string, scalar: GlslScalar, type: string): BuiltIn | undefined {
  switch (name) {
    case 'floatBitsToUint':
      return ([v]) => eachLane(v!, (lane) => floatBits(lane as number));
    case 'floatBitsToInt':
      return ([v]) => eachLane(v!, (lane) => floatBits(lane as number) | 0);
    case 'uintBitsToFloat':
    case 'intBitsToFloat':
      return ([v]) => eachLane(v!, (lane) => bitsFloat(lane as number));
    case 'bitCount':
      return ([v]) => eachLane(v!, (lane) => bitCount(lane as number));
    case 'findLSB':
      return ([v]) => eachLane(v!, (lane) => findLSB(lane as number));
    case 'findMSB':
      return ([v]) => eachLane(v!, (lane) => findMSB(scalar)(lane as number));
    case 'bitfieldReverse':
      return ([v]) => eachLane(v!, (lane) => storedLane(scalar, bitfieldReverse(lane as number)));
    case 'bitfieldExtract': {
      const extract = bitfieldExtract(scalar);
      return ([v, offset, bits]) =>
        eachLane(v!, (lane) => extract(lane as number, offset as number, bits as number));
    }
    case 'bitfieldInsert':
      return ([base, insert, offset, bits]) =>
        eachLanePair(base!, insert!, (a, b) =>
          storedLane(scalar, bitfieldInsert(a as number, b as number, offset as number, bits as number))
        );
    case 'transpose':
      return ([m]) => transposed(lanes(m!), shapeOf(type).rows);
    case 'outerProduct':
      return ([c, r]) => lanes(r!).flatMap((right) => lanes(c!).map((left) => Math.fround(left * right)));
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
  const scalar = argTypes[0] ? shapeOf(argTypes[0]).scalar : 'float';
  switch (name) {
    case 'modf':
      return ([x]) => {
        const whole = eachLane(x!, (lane) => Math.trunc(lane as number));
        return [eachLanePair(x!, whole, (a, b) => Math.fround((a as number) - (b as number))), whole];
      };
    case 'frexp':
      return ([x]) => {
        const exponent = eachLane(x!, (lane) => frexpExponent(lane as number));
        return [
          eachLanePair(x!, exponent, (a, e) => Math.fround((a as number) / 2 ** (e as number))),
          exponent,
        ];
      };
    case 'uaddCarry':
      return ([a, b]) => {
        const sum = eachLanePair(a!, b!, (x, y) => (x as number) + (y as number));
        return [
          eachLane(sum, (lane) => (lane as number) >>> 0),
          eachLane(sum, (lane) => ((lane as number) > 0xffffffff ? 1 : 0)),
        ];
      };
    case 'usubBorrow':
      return ([a, b]) => [
        eachLanePair(a!, b!, (x, y) => ((x as number) - (y as number)) >>> 0),
        eachLanePair(a!, b!, (x, y) => ((x as number) < (y as number) ? 1 : 0)),
      ];
    case 'umulExtended':
    case 'imulExtended':
      return ([a, b]) => {
        const wide = (x: Lane, y: Lane) =>
          scalar === 'int'
            ? BigInt(x as number) * BigInt(y as number)
            : BigInt((x as number) >>> 0) * BigInt((y as number) >>> 0);
        const high = eachLanePair(a!, b!, (x, y) =>
          storedLane(scalar, Number(BigInt.asIntN(32, wide(x, y) >> 32n)))
        );
        const low = eachLanePair(a!, b!, (x, y) => storedLane(scalar, Number(BigInt.asIntN(32, wide(x, y)))));
        return [0, high, low];
      };
    default:
      return undefined;
  }
}

/** The exponent `frexp` gives: the fraction lies in [0.5, 1); zero, infinity and NaN give zero. */
function frexpExponent(value: number): number {
  if (value === 0 || !Number.isFinite(value)) return 0;
  return Math.floor(Math.log2(Math.abs(value))) + 1;
}
