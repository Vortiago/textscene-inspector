import { glslShapeOf, type GlslShape } from '../../template/glslTypes.js';
import { arithmeticLane, storedLane, type Lane, type Value } from './lanes.js';
import { equalValues } from './values.js';

/** A binary operation on two evaluated operands. */
export type Binary = (a: Value, b: Value) => Value;

/** `fn` on each lane, or on the lane itself. */
export function eachLane(value: Value, fn: (lane: Lane) => Lane): Value {
  return Array.isArray(value) ? (value as Lane[]).map(fn) : fn(value);
}

/** `fn` on matching lanes; a scalar operand stands for each lane of the other. */
export function eachLanePair(a: Value, b: Value, fn: (a: Lane, b: Lane) => Lane): Value {
  if (Array.isArray(a)) {
    if (Array.isArray(b)) return (a as Lane[]).map((lane, index) => fn(lane, b[index] as Lane));
    return (a as Lane[]).map((lane) => fn(lane, b));
  }
  if (Array.isArray(b)) return (b as Lane[]).map((lane) => fn(a, lane));
  return fn(a, b);
}

export const shapeOf = (type: string): GlslShape => {
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type, got ${type}`);
  return shape;
};

const isMatrix = (shape: GlslShape) => shape.columns > 1;

/** Column-major lane `row` of `column` in a matrix of `rows` rows. */
const at = (matrix: readonly number[], rows: number, column: number, row: number) =>
  matrix[column * rows + row]!;

/** The linear-algebra product of GLSL's `*` when either side is a matrix (GLSL 4.60, 5.10). */
function matrixProduct(left: GlslShape, right: GlslShape): Binary {
  const round = (value: number) => storedLane(left.scalar, value);
  if (isMatrix(left) && isMatrix(right))
    return (a, b) =>
      Array.from({ length: right.columns * left.rows }, (_, lane) => {
        const column = Math.floor(lane / left.rows);
        const row = lane % left.rows;
        let sum = 0;
        for (let k = 0; k < left.columns; k++)
          sum = round(
            sum + round(at(a as number[], left.rows, k, row) * at(b as number[], right.rows, column, k))
          );
        return sum;
      });
  if (isMatrix(left))
    return (a, b) =>
      Array.from({ length: left.rows }, (_, row) => {
        let sum = 0;
        for (let k = 0; k < left.columns; k++)
          sum = round(sum + round(at(a as number[], left.rows, k, row) * (b as number[])[k]!));
        return sum;
      });
  return (a, b) =>
    Array.from({ length: right.columns }, (_, column) => {
      let sum = 0;
      for (let k = 0; k < right.rows; k++)
        sum = round(sum + round((a as number[])[k]! * at(b as number[], right.rows, column, k)));
      return sum;
    });
}

const COMPARISONS: Readonly<Record<string, (a: number, b: number) => boolean>> = {
  OP_LESS: (a, b) => a < b,
  OP_GREATER: (a, b) => a > b,
  OP_LESS_EQUAL: (a, b) => a <= b,
  OP_GREATER_EQUAL: (a, b) => a >= b,
};

/** The operation of a binary operator on operands of `leftType` and `rightType`, or nothing for one it does not hold. */
export function binaryOperation(op: string, leftType: string, rightType: string): Binary | undefined {
  if (op === 'OP_EQUAL') return (a, b) => equalValues(a, b);
  if (op === 'OP_NOT_EQUAL') return (a, b) => !equalValues(a, b);
  if (op === 'OP_XOR') return (a, b) => a !== b;
  const comparison = COMPARISONS[op];
  if (comparison) return (a, b) => comparison(a as number, b as number);
  const left = glslShapeOf(leftType);
  const right = glslShapeOf(rightType);
  if (!left || !right) return undefined;
  if (
    op === 'OP_MUL' &&
    (isMatrix(left) || isMatrix(right)) &&
    left.columns * left.rows > 1 &&
    right.columns * right.rows > 1
  )
    return matrixProduct(left, right);
  const lane = arithmeticLane(op, left.scalar);
  if (!lane) return undefined;
  return (a, b) => eachLanePair(a, b, lane as (a: Lane, b: Lane) => Lane);
}

/** The operation of a unary operator on an operand of `type`. */
export function unaryOperation(op: string, type: string): ((value: Value) => Value) | undefined {
  if (op === 'OP_NOT') return (value) => !value;
  const { scalar } = shapeOf(type);
  if (op === 'OP_NEGATE') return (value) => eachLane(value, (lane) => storedLane(scalar, -(lane as number)));
  if (op === 'OP_BIT_INVERT')
    return (value) => eachLane(value, (lane) => storedLane(scalar, ~(lane as number)));
  return undefined;
}

/** `value + 1` or `value - 1` in each lane, for `++` and `--`. */
export function stepped(type: string, delta: number): (value: Value) => Value {
  const { scalar } = shapeOf(type);
  return (value) => eachLane(value, (lane) => storedLane(scalar, (lane as number) + delta));
}
